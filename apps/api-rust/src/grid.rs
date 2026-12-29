use crate::{App, Reply, connections, error, network, network_grid, ok, sqlite};
use axum::{
    Extension, Json,
    extract::{State, rejection::JsonRejection},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Connection, QueryBuilder, Sqlite, SqliteConnection};
use std::collections::HashSet;

#[derive(Deserialize)]
pub struct Patch {
    server_connection_id: i64,
    connection_id: Option<String>,
    dbname: Option<String>,
    lines: Vec<Line>,
}

#[derive(Deserialize)]
pub(crate) struct Line {
    pub action: String,
    pub local_key: String,
    pub table_selector: String,
    pub primary_key: Option<String>,
    pub primary_key_value: Option<Value>,
    #[serde(default)]
    params: Vec<Param>,
}

#[derive(Deserialize)]
struct Param {
    key: String,
    state: String,
    value: Option<Value>,
}

struct Table {
    name: String,
    fields: Vec<String>,
    writable: HashSet<String>,
    primary: usize,
}

fn quote(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

// Only accept a plain name or a single SQL double-quoted identifier.
fn identifier(input: &str) -> Option<(String, &str)> {
    parse_identifier(input, '"')
}

pub(crate) fn parse_identifier(input: &str, delimiter: char) -> Option<(String, &str)> {
    if let Some(mut rest) = input.strip_prefix(delimiter) {
        let mut name = String::new();
        loop {
            let (part, tail) = rest.split_once(delimiter)?;
            name.push_str(part);
            let Some(after_quote) = tail.strip_prefix(delimiter) else {
                return Some((name, tail));
            };
            name.push(delimiter);
            rest = after_quote;
        }
    }
    let end = input
        .find(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .unwrap_or(input.len());
    if end == 0 || input.as_bytes()[0].is_ascii_digit() {
        return None;
    }
    Some((input[..end].to_owned(), &input[end..]))
}

// Only direct columns with their original names can be mapped back to a row.
// The database has already prepared the SQL and supplied the result column names.
pub(crate) fn select_source<'a>(
    sql: &'a str,
    columns: &[Value],
    delimiter: char,
) -> Option<(&'a str, bool)> {
    let sql = sql.trim();
    let sql = sql.strip_suffix(';').unwrap_or(sql).trim_end();
    let (select, rest) = sql.split_once(char::is_whitespace)?;
    if !select.eq_ignore_ascii_case("select") || columns.is_empty() {
        return None;
    }
    let mut rest = rest.trim_start();
    let all = rest.starts_with('*');
    if all {
        rest = &rest[1..];
    } else {
        for (index, column) in columns.iter().enumerate() {
            if index != 0 {
                rest = rest.trim_start().strip_prefix(',')?.trim_start();
            }
            let (mut name, mut tail) = parse_identifier(rest, delimiter)?;
            // Accept a direct table.column reference, never an expression or alias.
            if let Some(field) = tail.strip_prefix('.') {
                (name, tail) = parse_identifier(field, delimiter)?;
                rest = field;
            }
            if !rest.starts_with(delimiter)
                && matches!(
                    name.to_ascii_uppercase().as_str(),
                    "NULL"
                        | "TRUE"
                        | "FALSE"
                        | "CURRENT_DATE"
                        | "CURRENT_TIMESTAMP"
                        | "CURRENT_TIME"
                        | "CURRENT_USER"
                        | "SESSION_USER"
                        | "CURRENT_ROLE"
                        | "USER"
                )
            {
                return None;
            }
            if !name.eq_ignore_ascii_case(column["name"].as_str()?) {
                return None;
            }
            rest = tail;
        }
    }
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let (from, source) = rest.trim_start().split_once(char::is_whitespace)?;
    from.eq_ignore_ascii_case("from")
        .then_some((source.trim_start(), all))
}

pub(crate) fn matches_columns(columns: &[Value], all: bool, fields: &[&str], pk: &str) -> bool {
    let mut seen = HashSet::new();
    columns.iter().enumerate().all(|(i, column)| {
        let Some(name) = column["name"].as_str() else {
            return false;
        };
        seen.insert(name)
            && if all {
                fields.get(i) == Some(&name)
            } else {
                fields.contains(&name)
            }
    }) && seen.contains(pk)
        && (!all || fields.len() == columns.len())
}

// Reject joins, subqueries, set operations, grouping, and comments. Do not try to
// interpret the filter itself. It is never interpolated into a write statement.
pub(crate) fn select_tail(mut tail: &str) -> Option<()> {
    if tail.is_empty() {
        return Some(());
    }
    if !tail.starts_with(char::is_whitespace)
        || tail.contains([';', '\\', '#'])
        || tail.contains("--")
        || tail.contains("/*")
    {
        return None;
    }
    let mut words = tail.split_whitespace();
    match words.next()?.to_ascii_uppercase().as_str() {
        "WHERE" | "LIMIT" => (),
        "ORDER" if words.next()?.eq_ignore_ascii_case("by") => (),
        _ => return None,
    }
    words.next()?;
    while !tail.is_empty() {
        let first = tail.chars().next()?;
        if matches!(first, '\'' | '"' | '`') {
            tail = parse_identifier(tail, first)?.1;
        } else if first.is_ascii_alphanumeric() || first == '_' {
            let end = tail
                .find(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                .unwrap_or(tail.len());
            if matches!(
                tail[..end].to_ascii_uppercase().as_str(),
                "SELECT"
                    | "WITH"
                    | "VALUES"
                    | "FROM"
                    | "JOIN"
                    | "UNION"
                    | "INTERSECT"
                    | "EXCEPT"
                    | "GROUP"
                    | "HAVING"
                    | "INTO"
                    | "WINDOW"
                    | "FOR"
                    | "PROCEDURE"
            ) {
                return None;
            }
            tail = &tail[end..];
        } else {
            tail = &tail[first.len_utf8()..];
        }
    }
    Some(())
}

async fn describe(db: &mut SqliteConnection, name: &str) -> Result<Table, String> {
    let name: String = sqlx::query_scalar(
        "SELECT name FROM pragma_table_list
         WHERE schema = 'main' AND type = 'table' AND name = ? COLLATE NOCASE AND name NOT GLOB 'sqlite_*'",
    ).bind(name).fetch_optional(&mut *db).await.map_err(db_error)?
        .ok_or("Only ordinary SQLite tables can be edited")?;
    let columns = sqlx::query_as::<_, (String, i64, i64, String)>(
        "SELECT name, pk, hidden, type FROM pragma_table_xinfo(?, 'main') ORDER BY cid",
    )
    .bind(&name)
    .fetch_all(db)
    .await
    .map_err(db_error)?;
    let mut primary = None;
    let mut fields = Vec::new();
    let mut writable = HashSet::new();
    for (column, pk, hidden, kind) in columns {
        if pk != 0 {
            if primary.is_some() || hidden != 0 || kind.eq_ignore_ascii_case("blob") {
                return Err("A single visible primary key is required".into());
            }
            primary = Some(fields.len());
        }
        if hidden == 0 {
            writable.insert(column.clone());
        }
        if hidden != 1 {
            fields.push(column);
        }
    }
    Ok(Table {
        name,
        fields,
        writable,
        primary: primary.ok_or("A primary key is required")?,
    })
}

pub async fn metadata(db: &mut SqliteConnection, sql: &str, columns: &[Value]) -> Option<Value> {
    let (source, all) = select_source(sql, columns, '"')?;
    let (mut name, mut tail) = identifier(source)?;
    if name.eq_ignore_ascii_case("main") && tail.starts_with('.') {
        (name, tail) = identifier(&tail[1..])?;
    }
    select_tail(tail)?;
    let table = describe(db, &name).await.ok()?;
    let fields = table.fields.iter().map(String::as_str).collect::<Vec<_>>();
    if !matches_columns(columns, all, &fields, fields[table.primary]) {
        return None;
    }
    let generated = table
        .fields
        .iter()
        .filter(|name| !table.writable.contains(*name))
        .collect::<Vec<_>>();
    Some(json!({
        "editable":true, "single_table":true, "table_id":null, "schema_name":"main", "generated_columns":generated,
        "table":{"table_name":table.name, "schema_name":"main", "selector":quote(&table.name)},
        "primary":[{"attname":table.fields[table.primary],"attnum":table.primary+1}]
    }))
}

fn db_error(err: sqlx::Error) -> String {
    match err {
        sqlx::Error::Database(e) => e.message().to_owned(),
        _ => "Failed to apply SQLite changes".to_owned(),
    }
}

fn bind(query: &mut QueryBuilder<'_, Sqlite>, value: &Value) -> Result<(), String> {
    match value {
        Value::Bool(b) => query.push_bind(*b),
        Value::Number(n) if n.is_i64() => query.push_bind(n.as_i64().unwrap()),
        Value::Number(n) if n.is_f64() => query.push_bind(n.as_f64().unwrap()),
        Value::String(s) => query.push_bind(s.clone()),
        Value::Null => query.push_bind(None::<String>),
        _ => return Err("Expected a scalar SQLite value".into()),
    };
    Ok(())
}

pub(crate) fn parameters(
    line: &Line,
    known: impl Fn(&str) -> bool,
    writable: impl Fn(&str) -> bool,
) -> Result<Vec<(&str, &Value)>, String> {
    let mut keys = HashSet::new();
    let mut values = Vec::new();
    for param in &line.params {
        if !keys.insert(&param.key) || !known(&param.key) {
            return Err("Unknown or duplicate column".into());
        }
        if param.state == "default" && line.action == "insert" {
            continue;
        }
        if !writable(&param.key) {
            return Err("Cannot write to a generated column".into());
        }
        let value = match param.state.as_str() {
            "ok" => param.value.as_ref().ok_or("Missing column value")?,
            "null" => &Value::Null,
            _ => return Err("Invalid column state".into()),
        };
        values.push((param.key.as_str(), value));
    }
    Ok(values)
}

async fn apply_line(
    db: &mut SqliteConnection,
    table: &Table,
    line: &Line,
) -> Result<Value, String> {
    let pk = &table.fields[table.primary];
    if line.primary_key.as_ref() != Some(pk)
        && (line.action != "insert" || line.primary_key.is_some())
    {
        return Err("Wrong primary key for this table".into());
    }
    let values = parameters(
        line,
        |name| table.fields.iter().any(|field| field == name),
        |name| table.writable.contains(name),
    )?;
    let target = format!("main.{}", quote(&table.name));
    let mut query = QueryBuilder::<Sqlite>::new("");
    match line.action.as_str() {
        "insert" => {
            query.push("INSERT INTO ").push(target);
            if values.is_empty() {
                query.push(" DEFAULT VALUES");
            } else {
                query
                    .push(" (")
                    .push(
                        values
                            .iter()
                            .map(|(key, _)| quote(key))
                            .collect::<Vec<_>>()
                            .join(", "),
                    )
                    .push(") VALUES (");
                for (i, (_, value)) in values.iter().enumerate() {
                    if i > 0 {
                        query.push(", ");
                    }
                    bind(&mut query, value)?;
                }
                query.push(")");
            }
        }
        "update" if !values.is_empty() => {
            query.push("UPDATE ").push(target).push(" SET ");
            for (i, (key, value)) in values.iter().enumerate() {
                if i > 0 {
                    query.push(", ");
                }
                query.push(quote(key)).push(" = ");
                bind(&mut query, value)?;
            }
        }
        "delete" if values.is_empty() => {
            query.push("DELETE FROM ").push(target);
        }
        _ => return Err("Invalid grid action or parameters".into()),
    }
    if line.action != "insert" {
        query.push(" WHERE ").push(quote(pk)).push(" = ");
        bind(
            &mut query,
            line.primary_key_value
                .as_ref()
                .ok_or("Missing primary key value")?,
        )?;
    }
    query.push(" RETURNING *");
    let rows = query.build().fetch_all(db).await.map_err(db_error)?;
    let [row] = rows.as_slice() else {
        return Err("Expected to change exactly one row. Refresh the result and try again.".into());
    };
    let mut record = serde_json::Map::new();
    for (index, name) in table.fields.iter().enumerate() {
        record.insert(name.clone(), sqlite::cell(row, index).map_err(db_error)?);
    }
    Ok(json!({"state":line.action, "local_key":line.local_key, "row":record}))
}

async fn apply(db: &mut SqliteConnection, lines: &[Line]) -> Result<Vec<Value>, String> {
    let first = lines.first().ok_or("No row changes supplied")?;
    let (name, tail) = identifier(&first.table_selector).ok_or("Invalid table selector")?;
    if !tail.is_empty()
        || lines
            .iter()
            .any(|line| line.table_selector != first.table_selector)
    {
        return Err("Only one SQLite table can be edited at a time".into());
    }
    let mut tx = db.begin().await.map_err(db_error)?;
    let table = describe(&mut tx, &name).await?;
    let mut changes = Vec::new();
    for line in lines {
        changes.push(apply_line(&mut tx, &table, line).await?);
    }
    tx.commit().await.map_err(db_error)?;
    Ok(changes)
}

fn failed(status: u16, message: &str) -> Reply {
    let mut reply = error(status, message);
    reply.0["data"] =
        json!({"status":"FAILED","message":message,"changes_count":0,"changed":0,"changes":[]});
    reply
}

pub async fn patch(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    headers: axum::http::HeaderMap,
    body: Result<Json<Patch>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| failed(400, "Invalid row changes"))?;
    let profile = connections::profile(&app, user, input.server_connection_id)
        .await
        .map_err(|reply| {
            failed(
                reply.0["status"].as_u64().unwrap_or(400) as u16,
                reply.0["message"]
                    .as_str()
                    .unwrap_or("Connection unavailable"),
            )
        })?;
    if profile.read_only {
        return Err(failed(
            403,
            "This connection is read-only. Row changes are blocked.",
        ));
    }
    let changes = if profile.dbtype == "sqlite" {
        let mut db = sqlite::open(std::path::Path::new(&profile.dbname), false)
            .await
            .map_err(|_| failed(503, "Could not open SQLite database"))?;
        apply(&mut db, &input.lines).await
    } else {
        let tab = app.editors.get(
            &headers,
            input.server_connection_id,
            input.connection_id.as_deref(),
            input.dbname.as_deref(),
        )?;
        let socket = tab.socket.lock().await;
        if socket.is_none() {
            return Err(crate::editor::disconnected());
        }
        let mut db = network::open(&profile, &tab.database)
            .await
            .map_err(|e| failed(503, &e))?;
        network_grid::apply(&mut db, &input.lines).await
    }
    .map_err(|e| failed(400, &e))?;
    let message = format!("{} changes written", changes.len());
    Ok(ok(
        json!({"status":"OK","message":message,"changes":changes,"changed":changes.len(),"changes_count":changes.len()}),
        &message,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn database() -> SqliteConnection {
        let mut db = SqliteConnection::connect("sqlite::memory:").await.unwrap();
        sqlx::raw_sql(
            r#"
            CREATE TABLE "odd"" name" (id INTEGER PRIMARY KEY, "select" TEXT DEFAULT 'abc');
            INSERT INTO "odd"" name" VALUES (0, 'old');
            CREATE TABLE composite (id INTEGER, "select" TEXT, PRIMARY KEY(id,"select"));
            CREATE VIEW summary AS SELECT * FROM "odd"" name";
        "#,
        )
        .execute(&mut db)
        .await
        .unwrap();
        db
    }

    fn line(action: &str, id: i64, params: Value) -> Line {
        serde_json::from_value(json!({
            "table_selector":r#""odd"" name""#, "primary_key":"id", "primary_key_value":id,
            "local_key":format!("row-{id}"), "action":action, "params":params
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn metadata_only_for_an_unambiguous_sqlite_table() {
        let mut db = database().await;
        let columns = [json!({"name":"id"}), json!({"name":"select"})];
        let sql = r#"SELECT * FROM main."odd"" name" LIMIT 10;"#;
        let meta = metadata(&mut db, sql, &columns).await.unwrap();
        assert_eq!(meta["table"]["selector"], r#""odd"" name""#);
        assert_eq!(meta["primary"][0]["attname"], "id");
        assert!(metadata(&mut db, sql, &columns[1..]).await.is_none());
        for invalid in [
            "SELECT * FROM composite",
            "SELECT * FROM summary",
            r#"SELECT * FROM "odd"" name" JOIN summary"#,
            r#"SELECT id, 1 FROM "odd"" name""#,
            r#"SELECT * FROM "odd"" name"; DELETE FROM summary"#,
        ] {
            assert!(metadata(&mut db, invalid, &columns).await.is_none());
        }
    }

    #[tokio::test]
    async fn supports_direct_projections_and_keeps_ambiguous_results_read_only() {
        let mut db = database().await;
        let id = [json!({"name":"id"})];
        let rows = [json!({"name":"select"}), json!({"name":"id"})];
        let source = r#"main."odd"" name""#;
        for (projection, columns) in [("id", &id[..]), (r#""select", id"#, &rows[..])] {
            let sql = format!(
                "SELECT {projection} FROM {source} WHERE id IN (0, 1) ORDER BY id DESC LIMIT 10 OFFSET 0;"
            );
            let meta = metadata(&mut db, &sql, columns).await.unwrap();
            assert_eq!(meta["primary"][0]["attname"], "id");
        }
        for sql in [
            format!("SELECT id AS id FROM {source}"),
            format!("SELECT id FROM {source} AS other"),
            format!("SELECT id FROM {source} WHERE id IN (SELECT id FROM summary)"),
            format!("SELECT id FROM {source} WHERE id = 0 UNION SELECT id FROM summary"),
            format!("SELECT id FROM {source} ORDER BY id; SELECT id FROM summary"),
            format!("SELECT id FROM {source} WHERE id > 1 GROUP BY id"),
        ] {
            assert!(metadata(&mut db, &sql, &id).await.is_none(), "{sql}");
        }
        let no_key = format!(r#"SELECT "select" FROM {source}"#);
        assert!(metadata(&mut db, &no_key, &rows[..1]).await.is_none());
        let repeated = format!("SELECT id, id FROM {source}");
        assert!(
            metadata(&mut db, &repeated, &[id[0].clone(), id[0].clone()])
                .await
                .is_none()
        );
    }

    #[tokio::test]
    async fn writes_bound_values_returns_rows_and_handles_defaults() {
        let mut db = database().await;
        let text = "'; DELETE FROM anything; --";
        let changes = apply(
            &mut db,
            &[
                line(
                    "update",
                    0,
                    json!([{"key":"select","value":text,"state":"ok"}]),
                ),
                line("insert", 1, json!([{"key":"id","state":"default"}])),
                line("insert", 2, json!([{"key":"select","state":"null"}])),
                line("delete", 0, json!([])),
            ],
        )
        .await
        .unwrap();
        assert_eq!(changes[0]["row"]["select"], text);
        assert_eq!(changes[1]["row"], json!({"id":1,"select":"abc"}));
        assert_eq!(changes[2]["row"], json!({"id":2,"select":null}));
        assert_eq!(
            changes[3],
            json!({"local_key":"row-0","state":"delete","row":{"id":0,"select":text}})
        );
    }

    #[tokio::test]
    async fn invalid_batches_leave_all_rows_unchanged() {
        let mut db = database().await;
        let mut other = line("delete", 0, json!([]));
        other.table_selector = "composite".into();
        let mut bad_key = line("delete", 0, json!([]));
        bad_key.primary_key = Some("select".into());
        for invalid in [
            other,
            bad_key,
            line(
                "update",
                0,
                json!([{"key":"missing","state":"ok","value":1}]),
            ),
            line("delete", 77, json!([])),
        ] {
            assert!(
                apply(&mut db, &[line("delete", 0, json!([])), invalid])
                    .await
                    .is_err()
            );
            let count: i64 = sqlx::query_scalar(r#"SELECT count(*) FROM "odd"" name""#)
                .fetch_one(&mut db)
                .await
                .unwrap();
            assert_eq!(count, 1);
        }
    }
}
