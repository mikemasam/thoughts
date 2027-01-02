//! An editor can retain its network connection across statements. AI and export
//! requests use independent connections and never share an editor's transaction.
use crate::connections::Profile;
use axum::body::Body;
use futures_util::{StreamExt, TryStreamExt, stream::BoxStream};
use serde_json::{Value, json};
use sqlx::{
    Column, ConnectOptions, Connection, Either, Executor, MySqlConnection, PgConnection, Row,
    Statement, TypeInfo, ValueRef,
    mysql::{MySqlConnectOptions, MySqlDatabaseError, MySqlRow},
    postgres::{PgConnectOptions, PgDatabaseError, PgErrorPosition, PgRow, PgValueFormat},
    types::BigDecimal,
};
use std::{
    io,
    time::{Duration, Instant},
};
use tokio::time::timeout;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_PREVIEW_BYTES: usize = 8 * 1024 * 1024;
const DISCONNECTED: &str = "Database connection lost. Reconnect before continuing.";
const TIMED_OUT: &str =
    "Database query timed out. Reconnect and verify the outcome before retrying.";
const PG_CONNECT: &str =
    "Could not connect to PostgreSQL. Check the server, database and credentials.";
const MYSQL_CONNECT: &str =
    "Could not connect to MySQL. Check the server, database and credentials.";

// These failures leave the session unusable or its state unknown. Ordinary SQL
// errors must keep the session alive so the user can issue ROLLBACK.
pub fn is_connection_error(message: &str) -> bool {
    matches!(
        message,
        DISCONNECTED
            | TIMED_OUT
            | PG_CONNECT
            | MYSQL_CONNECT
            | "PostgreSQL connection timed out"
            | "MySQL connection timed out"
    )
}

pub enum Database {
    Postgres(PgConnection),
    Mysql(MySqlConnection),
}

pub async fn postgres(profile: &Profile, dbname: &str) -> Result<PgConnection, String> {
    let database = if dbname.is_empty() {
        "postgres"
    } else {
        dbname
    };
    let options = PgConnectOptions::new_without_pgpass()
        .host(&profile.hostname)
        .port(profile.port)
        .username(&profile.username)
        .password(&profile.password)
        .database(database)
        .options([("statement_timeout", "20000")])
        .disable_statement_logging();
    timeout(CONNECT_TIMEOUT, options.connect())
        .await
        .map_err(|_| "PostgreSQL connection timed out")?
        .map_err(|_| PG_CONNECT.into())
}

pub async fn mysql(profile: &Profile, dbname: &str) -> Result<MySqlConnection, String> {
    let mut options = MySqlConnectOptions::new()
        .host(&profile.hostname)
        .port(profile.port)
        .username(&profile.username)
        .password(&profile.password)
        .disable_statement_logging();
    if !dbname.is_empty() {
        options = options.database(dbname);
    }
    timeout(CONNECT_TIMEOUT, options.connect())
        .await
        .map_err(|_| "MySQL connection timed out")?
        .map_err(|_| MYSQL_CONNECT.into())
}

pub async fn open(profile: &Profile, dbname: &str) -> Result<Database, String> {
    let dbname = if dbname.is_empty() {
        &profile.dbname
    } else {
        dbname
    };
    match profile.dbtype.as_str() {
        "postgres" => postgres(profile, dbname).await.map(Database::Postgres),
        "mysql" => mysql(profile, dbname).await.map(Database::Mysql),
        _ => Err("Unsupported network database".into()),
    }
}

// Connection setup is sanitized in postgres() and mysql(). Only expose
// server diagnostics for SQL errors, never the driver's connection details.
pub(crate) fn failure(error: sqlx::Error) -> String {
    let err = match error {
        sqlx::Error::Database(err) => err,
        sqlx::Error::Io(_) | sqlx::Error::Tls(_) | sqlx::Error::Protocol(_) => {
            return DISCONNECTED.into();
        }
        _ => return "Database query failed".into(),
    };
    let mysql = err.try_downcast_ref::<MySqlDatabaseError>();
    let code = err.code();
    if mysql.is_some_and(|e| matches!(e.number(), 1053 | 2006 | 2013 | 4031))
        || code.as_deref().is_some_and(|state| {
            state.starts_with("08")
                || matches!(state, "57P01" | "57P02" | "57P03" | "57P05" | "25P03")
        })
    {
        return DISCONNECTED.into();
    }
    if code.as_deref().is_some_and(|state| state.starts_with("28"))
        || mysql.is_some_and(|e| matches!(e.number(), 1045 | 1698))
    {
        return "Database authentication failed".into();
    }

    let mut lines = vec![err.message().to_owned()];
    if let Some(pg) = err.try_downcast_ref::<PgDatabaseError>() {
        if let Some(detail) = pg.detail() {
            lines.push(format!("Detail: {detail}"));
        }
        if let Some(hint) = pg.hint() {
            lines.push(format!("Hint: {hint}"));
        } else if pg.code() == "25P02" {
            lines.push("Hint: Issue ROLLBACK to continue.".into());
        }
        match pg.position() {
            Some(PgErrorPosition::Original(pos)) => lines.push(format!("Position: {pos}")),
            Some(PgErrorPosition::Internal { position, .. }) => {
                lines.push(format!("Internal query position: {position}"));
            }
            None => {}
        }
    }
    if let Some(mysql) = mysql {
        lines.push(format!("MySQL error: {}", mysql.number()));
    }
    if let Some(code) = code {
        lines.push(format!("SQLSTATE: {code}"));
    }
    lines.join("\n")
}

async fn timed<T>(future: impl Future<Output = Result<T, sqlx::Error>>) -> Result<T, String> {
    timeout(TIMEOUT, future)
        .await
        .map_err(|_| TIMED_OUT)?
        .map_err(failure)
}

pub async fn databases(profile: &Profile) -> Result<Vec<String>, String> {
    match open(profile, &profile.dbname).await? {
        Database::Postgres(mut db) => {
            timed(
                sqlx::query_scalar(
                    "SELECT datname::text FROM pg_catalog.pg_database
             WHERE datallowconn AND NOT datistemplate AND has_database_privilege(oid, 'CONNECT')
             ORDER BY datname",
                )
                .fetch_all(&mut db),
            )
            .await
        }
        Database::Mysql(mut db) => {
            timed(
                // MySQL may mark catalog identifiers BINARY for case-sensitive
                // collations. Decode the known UTF-8 metadata without relying on that flag.
                sqlx::query(
                    "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME",
                )
                .try_map(|row: MySqlRow| row.try_get_unchecked(0))
                .fetch_all(&mut db),
            )
            .await
        }
    }
}

pub async fn schemas(profile: &Profile, dbname: &str) -> Result<Vec<String>, String> {
    match open(profile, dbname).await? {
        Database::Postgres(mut db) => {
            timed(
                sqlx::query_scalar(
                    "SELECT schema_name::text FROM information_schema.schemata
             WHERE schema_name NOT LIKE 'pg_%' AND schema_name <> 'information_schema'
             ORDER BY schema_name",
                )
                .fetch_all(&mut db),
            )
            .await
        }
        Database::Mysql(_) => Ok(vec![dbname.to_owned()]),
    }
}

pub async fn tables(
    profile: &Profile,
    dbname: &str,
    schema: &str,
) -> Result<Vec<(String, String)>, String> {
    match open(profile, dbname).await? {
        Database::Postgres(mut db) => {
            timed(
                sqlx::query_as(
                    "SELECT table_name::text,table_type::text FROM information_schema.tables
             WHERE table_schema=$1 ORDER BY table_name",
                )
                .bind(schema)
                .fetch_all(&mut db),
            )
            .await
        }
        Database::Mysql(mut db) => {
            timed(
                sqlx::query(
                    "SELECT TABLE_NAME,TABLE_TYPE FROM information_schema.TABLES
             WHERE TABLE_SCHEMA=? ORDER BY TABLE_NAME",
                )
                .bind(dbname)
                .try_map(mysql_catalog_pair)
                .fetch_all(&mut db),
            )
            .await
        }
    }
}

pub async fn columns(
    profile: &Profile,
    dbname: &str,
    schema: &str,
    table: &str,
) -> Result<Vec<(String, String)>, String> {
    match open(profile, dbname).await? {
        Database::Postgres(mut db) => {
            timed(
                sqlx::query_as(
                    "SELECT column_name::text,data_type::text FROM information_schema.columns
             WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position",
                )
                .bind(schema)
                .bind(table)
                .fetch_all(&mut db),
            )
            .await
        }
        Database::Mysql(mut db) => {
            timed(
                sqlx::query(
                    "SELECT COLUMN_NAME,DATA_TYPE FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY ORDINAL_POSITION",
                )
                .bind(dbname)
                .bind(table)
                .try_map(mysql_catalog_pair)
                .fetch_all(&mut db),
            )
            .await
        }
    }
}

fn mysql_catalog_pair(row: MySqlRow) -> Result<(String, String), sqlx::Error> {
    Ok((row.try_get_unchecked(0)?, row.try_get_unchecked(1)?))
}

// Keep the JSON consumed by React exact for IDs that exceed JS's safe integer range.
fn integer(n: i64) -> Value {
    if n.unsigned_abs() <= 9_007_199_254_740_991 {
        Value::from(n)
    } else {
        Value::String(n.to_string())
    }
}

fn pg_cell(row: &PgRow, i: usize) -> Result<Value, sqlx::Error> {
    let raw = row.try_get_raw(i)?;
    if raw.is_null() {
        return Ok(Value::Null);
    }
    Ok(match raw.type_info().name() {
        "BOOL" => Value::from(row.try_get::<bool, _>(i)?),
        "INT2" => Value::from(row.try_get::<i16, _>(i)?),
        "INT4" => Value::from(row.try_get::<i32, _>(i)?),
        "INT8" => integer(row.try_get(i)?),
        "OID" => Value::from(row.try_get::<sqlx::postgres::types::Oid, _>(i)?.0),
        "FLOAT4" => Value::from(row.try_get::<f32, _>(i)?),
        "FLOAT8" => Value::from(row.try_get::<f64, _>(i)?),
        "NUMERIC" => Value::String(row.try_get::<BigDecimal, _>(i)?.to_string()),
        "TEXT[]" | "VARCHAR[]" => json!(row.try_get::<Vec<Option<String>>, _>(i)?),
        "INT4[]" => json!(row.try_get::<Vec<Option<i32>>, _>(i)?),
        "INT8[]" => Value::Array(
            row.try_get::<Vec<Option<i64>>, _>(i)?
                .into_iter()
                .map(|n| n.map_or(Value::Null, integer))
                .collect(),
        ),
        "BOOL[]" => json!(row.try_get::<Vec<Option<bool>>, _>(i)?),
        ty => {
            let bytes = raw.as_bytes().map_err(sqlx::Error::Decode)?;
            if raw.format() == PgValueFormat::Text {
                Value::String(raw.as_str().map_err(sqlx::Error::Decode)?.to_owned())
            } else if ty == "UUID" {
                Value::String(
                    uuid::Uuid::from_slice(bytes)
                        .map_err(|e| sqlx::Error::Decode(Box::new(e)))?
                        .to_string(),
                )
            } else if ty == "BYTEA" || bytes.contains(&0) {
                Value::String(format!("\\x{}", hex::encode(bytes)))
            } else {
                Value::String(
                    std::str::from_utf8(bytes)
                        .map(str::to_owned)
                        .unwrap_or_else(|_| format!("\\x{}", hex::encode(bytes))),
                )
            }
        }
    })
}

fn mysql_cell(row: &MySqlRow, i: usize) -> Result<Value, sqlx::Error> {
    let raw = row.try_get_raw(i)?;
    if raw.is_null() {
        return Ok(Value::Null);
    }
    Ok(match raw.type_info().name() {
        "TINYINT" | "SMALLINT" | "MEDIUMINT" | "INT" | "BIGINT" => integer(row.try_get(i)?),
        ty if ty.ends_with(" UNSIGNED") => {
            let n = row.try_get::<u64, _>(i)?;
            if n > 9_007_199_254_740_991 {
                Value::String(n.to_string())
            } else {
                Value::from(n)
            }
        }
        "BOOLEAN" => Value::from(row.try_get_unchecked::<bool, _>(i)?),
        "FLOAT" => Value::from(row.try_get::<f32, _>(i)?),
        "DOUBLE" => Value::from(row.try_get::<f64, _>(i)?),
        "DECIMAL" => Value::String(row.try_get::<BigDecimal, _>(i)?.to_string()),
        ty if ty.ends_with("BLOB")
            || ty.ends_with("BINARY")
            || matches!(ty, "BIT" | "GEOMETRY") =>
        {
            Value::String(format!(
                "0x{}",
                hex::encode(row.try_get_unchecked::<&[u8], _>(i)?)
            ))
        }
        _ => Value::String(row.try_get_unchecked(i)?),
    })
}

fn values<R: Row>(
    row: &R,
    cell: fn(&R, usize) -> Result<Value, sqlx::Error>,
) -> Result<Vec<Value>, String> {
    (0..row.len())
        .map(|i| {
            cell(row, i)
                .map_err(|_| format!("Could not decode column {}. Try casting it to text.", i + 1))
        })
        .collect()
}

fn object<R: Row>(row: &R, cells: Vec<Value>) -> Value {
    Value::Object(
        row.columns()
            .iter()
            .map(|c| c.name().to_owned())
            .zip(cells)
            .collect(),
    )
}

pub fn pg_row(row: &PgRow) -> Result<Value, String> {
    Ok(object(row, values(row, pg_cell)?))
}

pub fn mysql_row(row: &MySqlRow) -> Result<Value, String> {
    Ok(object(row, values(row, mysql_cell)?))
}

// A read-only transaction is the main safeguard. In MySQL, DDL can implicitly
// commit a transaction, and SELECT INTO can target a server file.
pub(crate) fn validate(sql: &str, read_only: bool) -> Result<(), String> {
    let sql = sql.trim();
    if sql.is_empty() || sql.contains('\0') {
        return Err("Enter one SQL statement".into());
    }
    if read_only {
        let mut words = sql
            .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
            .filter(|s| !s.is_empty());
        let first = words.next().unwrap_or_default().to_ascii_uppercase();
        if !matches!(first.as_str(), "SELECT" | "WITH" | "SHOW" | "VALUES")
            || !sql.starts_with(|c: char| c.is_ascii_alphabetic())
            || sql.contains("/*!")
            || sql.to_ascii_uppercase().contains("/*M!")
            || words.any(|word| {
                matches!(
                    word.to_ascii_uppercase().as_str(),
                    "OUTFILE" | "DUMPFILE" | "LOAD_FILE"
                )
            })
        {
            return Err(
                "This connection is read-only. Use a single SELECT, WITH, SHOW or VALUES query."
                    .into(),
            );
        }
    }
    Ok(())
}

fn describe<C: Column>(columns: &[C]) -> Vec<Value> {
    columns
        .iter()
        .map(|c| json!({"name": c.name(), "typename":c.type_info().name().to_lowercase()}))
        .collect()
}

async fn control(db: &mut Database, command: &'static str) -> Result<(), String> {
    match db {
        Database::Postgres(conn) => {
            timed(conn.execute(command)).await?;
        }
        Database::Mysql(conn) => {
            timed(conn.execute(command)).await?;
        }
    }
    Ok(())
}

// Some server versions reject transaction control in prepared statements.
// Only fixed transaction commands can bypass single-statement preparation here.
fn transaction_command(sql: &str) -> Option<&'static str> {
    let command = sql.trim().trim_end_matches(';').trim_end();
    if command.len() > 40 {
        return None;
    }
    match command.to_ascii_uppercase().as_str() {
        "BEGIN" | "BEGIN WORK" | "BEGIN TRANSACTION" | "START TRANSACTION" => {
            Some("START TRANSACTION")
        }
        "BEGIN READ ONLY" | "START TRANSACTION READ ONLY" => Some("START TRANSACTION READ ONLY"),
        "COMMIT" | "COMMIT WORK" => Some("COMMIT"),
        "ROLLBACK" | "ROLLBACK WORK" => Some("ROLLBACK"),
        _ => None,
    }
}

async fn prepare(db: &mut Database, sql: &str) -> Result<Vec<Value>, String> {
    // A table may have been altered or shadowed by a temporary table since the
    // last run. Prepare against the active session schema, including search_path.
    match db {
        Database::Postgres(conn) => {
            timed(conn.clear_cached_statements()).await?;
            let statement = timed(conn.prepare(sql)).await?;
            Ok(describe(statement.columns()))
        }
        Database::Mysql(conn) => {
            timed(conn.clear_cached_statements()).await?;
            let statement = timed(conn.prepare(sql)).await?;
            Ok(describe(statement.columns()))
        }
    }
}

// This is a routing hint only for writable editors. The database parses the
// whole input once. Never split statements, replay SQL or relax read-only mode.
fn has_batch(sql: &str, mysql: bool) -> bool {
    let mut input = sql.as_bytes();
    let mut ended = false;
    while let Some((&ch, rest)) = input.split_first() {
        if ch.is_ascii_whitespace() {
            input = rest;
        } else if input.starts_with(b"--") || (mysql && ch == b'#') {
            input = input.splitn(2, |&c| c == b'\n').nth(1).unwrap_or_default();
        } else if input.starts_with(b"/*") {
            let Some(end) = input[2..].windows(2).position(|w| w == b"*/") else {
                break;
            };
            input = &input[end + 4..];
        } else if ch == b';' {
            ended = true;
            input = rest;
        } else if ended {
            return true;
        } else if matches!(ch, b'\'' | b'"' | b'`') {
            input = rest;
            while let Some((&next, tail)) = input.split_first() {
                input = tail;
                if next == ch {
                    if input.first() != Some(&ch) {
                        break;
                    }
                    input = &input[1..];
                } else if mysql && next == b'\\' && !input.is_empty() {
                    input = &input[1..];
                }
            }
        } else {
            input = rest;
        }
    }
    false
}

enum Event {
    Postgres(PgRow),
    Mysql(MySqlRow),
    Done(u64),
}

impl Event {
    fn columns(&self) -> Vec<Value> {
        match self {
            Event::Postgres(row) => describe(row.columns()),
            Event::Mysql(row) => describe(row.columns()),
            Event::Done(_) => Vec::new(),
        }
    }

    fn cells(self) -> Result<Vec<Value>, String> {
        match self {
            Event::Postgres(row) => values(&row, pg_cell),
            Event::Mysql(row) => values(&row, mysql_cell),
            Event::Done(_) => unreachable!("expected a result row"),
        }
    }
}

// Prepare single statements first so the server still rejects multiple statements.
// Request text on the wire to preserve JSON literals and the session's date formatting.
pub(crate) fn needs_text(ty: &str) -> bool {
    matches!(
        ty,
        "json"
            | "jsonb"
            | "date"
            | "time"
            | "timetz"
            | "timestamp"
            | "timestamptz"
            | "datetime"
            | "year"
            | "time with time zone"
            | "time without time zone"
            | "timestamp with time zone"
            | "timestamp without time zone"
    )
}

fn text_results(columns: &[Value]) -> bool {
    columns
        .iter()
        .any(|column| column["typename"].as_str().is_some_and(needs_text))
}

fn events<'a>(
    db: &'a mut Database,
    sql: &'a str,
    text: bool,
) -> BoxStream<'a, Result<Event, String>> {
    match db {
        Database::Postgres(conn) => {
            let stream = if text {
                conn.fetch_many(sqlx::raw_sql(sql))
            } else {
                conn.fetch_many(sqlx::query(sql))
            };
            stream
                .map_ok(|event| match event {
                    Either::Right(row) => Event::Postgres(row),
                    Either::Left(done) => Event::Done(done.rows_affected()),
                })
                .map_err(failure)
                .boxed()
        }
        Database::Mysql(conn) => {
            let stream = if text {
                conn.fetch_many(sqlx::raw_sql(sql))
            } else {
                conn.fetch_many(sqlx::query(sql))
            };
            stream
                .map_ok(|event| match event {
                    Either::Right(row) => Event::Mysql(row),
                    Either::Left(done) => Event::Done(done.rows_affected()),
                })
                .map_err(failure)
                .boxed()
        }
    }
}

pub async fn query(
    profile: &Profile,
    dbname: &str,
    sql: &str,
    read_only: bool,
    limit: usize,
) -> Result<Value, String> {
    let mut db = open(profile, dbname).await?;
    query_on(&mut db, sql, profile.read_only || read_only, limit).await
}

// The owner must discard a cancelled or disconnected session, and never
// transfer an open transaction to a different connection profile.
pub async fn query_on(
    db: &mut Database,
    sql: &str,
    read_only: bool,
    limit: usize,
) -> Result<Value, String> {
    validate(sql, read_only)?;
    if !read_only {
        return run_statement(db, sql, false, limit).await;
    }
    control(db, "START TRANSACTION READ ONLY").await?;
    let result = run_statement(db, sql, true, limit).await;
    // Always release the read snapshot, including after a prepare or decode
    // error. A failed rollback means the connection cannot be reused.
    control(db, "ROLLBACK")
        .await
        .map_err(|_| DISCONNECTED.to_owned())?;
    result
}

async fn run_statement(
    db: &mut Database,
    sql: &str,
    read_only: bool,
    limit: usize,
) -> Result<Value, String> {
    let started = Instant::now();
    if !read_only && let Some(command) = transaction_command(sql) {
        control(db, command).await?;
        return Ok(json!({
            "sql":sql, "rows":[], "columns":[], "fields":[],
            "timing_ms":started.elapsed().as_secs_f64()*1000.0,
            "message":"Query completed successfully.", "error":false, "truncated":false
        }));
    }
    let batch = !read_only && has_batch(sql, matches!(db, Database::Mysql(_)));
    let mut columns = if batch {
        Vec::new()
    } else {
        prepare(db, sql).await?
    };
    let metadata = if !read_only && !columns.is_empty() {
        timeout(TIMEOUT, crate::network_grid::metadata(db, sql, &columns))
            .await
            .map_err(|_| TIMED_OUT)?
    } else {
        None
    };
    let metadata = metadata.unwrap_or_else(|| {
        json!({
            "editable": false, "single_table": false, "table_id": null,
            "schema_name": null, "table": null, "primary": []
        })
    });
    let mut stream = events(db, sql, batch || text_results(&columns));
    let mut has_rows = false;
    let mut result_sets = 0;
    let mut rows = Vec::new();
    let mut affected = 0u64;
    let mut preview_bytes = 0;
    let mut truncated = false;
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    let limit = limit.clamp(1, 100);
    // Drain the result even after reaching the preview limit. This surfaces
    // late server errors and leaves the wire protocol ready for the next query.
    while let Some(event) = tokio::time::timeout_at(deadline, stream.try_next())
        .await
        .map_err(|_| TIMED_OUT)?
        .map_err(|e| {
            if batch && !is_connection_error(&e) {
                format!("{e}\nEarlier statements may have committed. Check before retrying.")
            } else {
                e
            }
        })?
    {
        match event {
            Event::Done(changed) => {
                // PostgreSQL reports a SELECT row count here too.
                if !batch || !has_rows {
                    affected = affected.saturating_add(changed);
                }
                has_rows = false;
            }
            row => {
                // Each grid has one column layout. Keep the latest nonempty
                // result rather than mislabelling earlier, differently shaped rows.
                if batch && !has_rows {
                    result_sets += 1;
                    columns = row.columns();
                    rows.clear();
                    truncated = false;
                    preview_bytes = 0;
                }
                has_rows = true;
                if truncated {
                    continue;
                }
                let cells = row.cells()?;
                let object = columns
                    .iter()
                    .zip(cells)
                    .map(|(col, value)| {
                        (col["name"].as_str().unwrap_or_default().to_owned(), value)
                    })
                    .collect();
                let row = Value::Object(object);
                preview_bytes += row.to_string().len();
                if rows.len() == limit || preview_bytes > MAX_PREVIEW_BYTES {
                    truncated = true;
                    continue;
                }
                rows.push(row);
            }
        }
    }
    let mut message = if result_sets > 1 {
        "Batch completed. Showing the last nonempty result set.".to_owned()
    } else {
        "Query completed successfully.".to_owned()
    };
    if truncated {
        message.push_str(&format!(" Preview limited to {} rows.", rows.len()));
    }
    let mut result = json!({
        "sql":sql, "rows":rows, "columns":columns, "fields":[], "metadata":metadata,
        "timing_ms":started.elapsed().as_secs_f64()*1000.0,
        "message":message, "error":false, "truncated":truncated
    });
    let command = sql
        .trim_start()
        .split(|c: char| !c.is_ascii_alphabetic())
        .next()
        .unwrap_or_default();
    let is_write = matches!(
        command.to_ascii_uppercase().as_str(),
        "INSERT" | "DELETE" | "UPDATE" | "MERGE" | "REPLACE"
    ) || (command.eq_ignore_ascii_case("with") && columns.is_empty());
    if (batch && affected > 0) || (!batch && is_write) {
        result["affected_rows"] = json!(affected);
    }
    Ok(result)
}

fn csv_writer() -> csv::Writer<Vec<u8>> {
    csv::WriterBuilder::new()
        .terminator(csv::Terminator::CRLF)
        .from_writer(Vec::new())
}

fn csv_field(value: Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(s) => s,
        value => value.to_string(),
    }
}

pub async fn export(profile: &Profile, dbname: &str, sql: &str) -> Result<Body, String> {
    validate(sql, true)?;
    let mut db = open(profile, dbname).await?;
    control(&mut db, "START TRANSACTION READ ONLY").await?;
    let columns = prepare(&mut db, sql).await?;
    if columns.is_empty() {
        return Err("Export requires a query with result columns".into());
    }
    let mut writer = csv_writer();
    writer
        .write_record(
            columns
                .iter()
                .map(|c| c["name"].as_str().unwrap_or_default()),
        )
        .map_err(|_| "Could not encode CSV header")?;
    let sql = sql.to_owned();
    // The body drives the database cursor. Dropping the HTTP response drops the
    // connection too, so there is no background producer buffering the result.
    let output = async_stream::try_stream! {
        let mut stream = events(&mut db, &sql, text_results(&columns));
        while let Some(event) = timeout(TIMEOUT, stream.try_next()).await
            .map_err(io::Error::other)?.map_err(io::Error::other)? {
            if !matches!(event, Event::Done(_)) {
                let cells = event.cells().map_err(io::Error::other)?;
                writer.write_record(cells.into_iter().map(csv_field)).map_err(io::Error::other)?;
                if writer.get_ref().len() >= 64 * 1024 {
                    yield writer.into_inner().map_err(|e| e.into_error())?;
                    writer = csv_writer();
                }
            }
        }
        let last = writer.into_inner().map_err(|e| e.into_error())?;
        if !last.is_empty() {
            yield last;
        }
    };
    Ok(Body::from_stream(output.map_err(|e: io::Error| e)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batch_detection_skips_quoted_semicolons_and_trailing_comments() {
        assert!(!has_batch(
            "SELECT 'left;right', 'it''s;ok'; -- done",
            false
        ));
        assert!(!has_batch("SELECT 1 /* ; */; /* done */", false));
        assert!(!has_batch("SELECT 1; # done", true));
        assert!(has_batch("SELECT 1; -- next\n SELECT 2", false));
        assert!(has_batch(
            "BEGIN; INSERT INTO t VALUES (';'); COMMIT;",
            true
        ));
    }

    #[test]
    fn control_commands_never_consume_an_extra_statement() {
        assert_eq!(transaction_command(" begin; "), Some("START TRANSACTION"));
        assert_eq!(transaction_command("ROLLBACK WORK"), Some("ROLLBACK"));
        assert!(transaction_command("COMMIT; DELETE FROM items").is_none());
        assert!(transaction_command("ROLLBACK TO SAVEPOINT first").is_none());
        assert!(is_connection_error(&failure(sqlx::Error::Io(
            io::ErrorKind::ConnectionReset.into()
        ))));
        assert!(!is_connection_error(
            "Transaction aborted. Issue ROLLBACK to continue"
        ));
    }

    #[test]
    fn restricts_read_only_sql_and_preserves_large_ids() {
        assert!(validate("WITH t AS (SELECT 1) SELECT * FROM t", true).is_ok());
        for sql in [
            "UPDATE x SET foo=1",
            "SET TRANSACTION READ WRITE",
            "SELECT 1 INTO OUTFILE 'x'",
            "SELECT /*! code */ 1",
            "SELECT LOAD_FILE('x')",
        ] {
            assert!(validate(sql, true).is_err(), "{sql}");
        }
        assert!(validate("UPDATE x SET foo=1", false).is_ok());
        assert_eq!(integer(42), 42);
        assert_eq!(integer(i64::MAX), i64::MAX.to_string());
    }
}
