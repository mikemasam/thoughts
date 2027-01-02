use crate::{
    grid::{Line, matches_columns, parameters, parse_identifier, select_source, select_tail},
    network::{self, Database, failure as db_error},
};
use serde_json::{Value, json};
use sqlx::{Connection, MySqlConnection, PgConnection, Row};

#[derive(Clone, Copy, PartialEq)]
enum Engine {
    Postgres,
    Mysql,
}

impl Engine {
    fn quote(self, name: &str) -> String {
        match self {
            Self::Postgres => format!("\"{}\"", name.replace('"', "\"\"")),
            Self::Mysql => format!("`{}`", name.replace('`', "``")),
        }
    }

    fn source(self, input: &str) -> Option<(String, &str)> {
        let delimiter = if self == Self::Mysql { '`' } else { '"' };
        let (mut name, tail) = parse_identifier(input, delimiter)?;
        if name.is_empty() || name.contains('\0') {
            return None;
        }
        if self == Self::Postgres && !input.starts_with('"') {
            name.make_ascii_lowercase();
        }
        Some((name, tail))
    }

    fn parse(self, input: &str, preview: bool) -> Option<Target> {
        let (first, rest) = self.source(input)?;
        let (schema, name, tail) = if let Some(next) = rest.strip_prefix('.') {
            let (name, tail) = self.source(next)?;
            (Some(first), name, tail)
        } else {
            (None, first, rest)
        };
        if preview {
            select_tail(tail)?;
        } else if !tail.is_empty() {
            return None;
        }
        Some(Target { schema, name })
    }
}

struct Target {
    schema: Option<String>,
    name: String,
}

struct Column {
    name: String,
    primary: bool,
    generated: bool,
    cast: String,
}

struct Table {
    engine: Engine,
    schema: String,
    name: String,
    columns: Vec<Column>,
    primary: usize,
}

impl Table {
    fn new(
        engine: Engine,
        schema: String,
        name: String,
        columns: Vec<Column>,
    ) -> Result<Self, String> {
        let mut keys = columns.iter().enumerate().filter(|(_, col)| col.primary);
        let (primary, _) = keys.next().ok_or("A primary key is required")?;
        if keys.next().is_some() {
            return Err("A single primary key is required".into());
        }
        Ok(Self {
            engine,
            schema,
            name,
            columns,
            primary,
        })
    }

    fn selector(&self) -> String {
        format!(
            "{}.{}",
            self.engine.quote(&self.schema),
            self.engine.quote(&self.name)
        )
    }

    async fn postgres(db: &mut PgConnection, target: &Target) -> Result<Self, String> {
        let engine = Engine::Postgres;
        let name = match &target.schema {
            Some(schema) => format!("{}.{}", engine.quote(schema), engine.quote(&target.name)),
            None => engine.quote(&target.name),
        };
        // PostgreSQL resolves unqualified names on this connection's search path.
        let rows = sqlx::query_as::<_, (String, String, String, bool, bool, String)>(
            "SELECT ns.nspname::text, t.relname::text, a.attname::text,
                    EXISTS(SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid=t.oid
                           AND i.indisprimary AND i.indnkeyatts=1 AND a.attnum=i.indkey[0]),
                    a.attgenerated <> '' OR a.attidentity='a',
                    pg_catalog.format_type(a.atttypid, NULL)
             FROM pg_catalog.pg_class t
             JOIN pg_catalog.pg_namespace ns ON ns.oid=t.relnamespace
             JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid
             WHERE t.oid=pg_catalog.to_regclass($1::text) AND t.relkind IN ('r','p')
               AND t.relpersistence <> 't'
               AND a.attnum>0 AND NOT a.attisdropped
             ORDER BY a.attnum",
        )
        .bind(name)
        .fetch_all(db)
        .await
        .map_err(db_error)?;
        let (schema, table, ..) = rows.first().ok_or("Expected a PostgreSQL table")?;
        let columns = rows
            .iter()
            .map(|(_, _, column, primary, generated, cast)| Column {
                name: column.clone(),
                primary: *primary,
                generated: *generated,
                cast: cast.clone(),
            })
            .collect();
        Self::new(Engine::Postgres, schema.clone(), table.clone(), columns)
    }

    async fn mysql(db: &mut MySqlConnection, target: &Target) -> Result<Self, String> {
        // Require a transactional engine so a failed batch never leaves partial changes.
        let rows = sqlx::query(
            "SELECT c.TABLE_SCHEMA,c.TABLE_NAME,c.COLUMN_NAME,c.COLUMN_KEY,c.EXTRA,c.DATA_TYPE
             FROM information_schema.COLUMNS c
             JOIN information_schema.TABLES t USING (TABLE_SCHEMA,TABLE_NAME)
             WHERE c.TABLE_SCHEMA=DATABASE() AND BINARY c.TABLE_NAME=BINARY ?
               AND t.TABLE_TYPE='BASE TABLE' AND t.ENGINE='InnoDB'
             ORDER BY c.ORDINAL_POSITION",
        )
        .bind(&target.name)
        // MySQL catalog text can carry the BINARY flag.
        .try_map(|row: sqlx::mysql::MySqlRow| {
            Ok((
                row.try_get_unchecked::<String, _>(0)?,
                row.try_get_unchecked::<String, _>(1)?,
                row.try_get_unchecked::<String, _>(2)?,
                row.try_get_unchecked::<String, _>(3)?,
                row.try_get_unchecked::<String, _>(4)?,
                row.try_get_unchecked::<String, _>(5)?,
            ))
        })
        .fetch_all(db)
        .await
        .map_err(db_error)?;
        let (schema, name, ..) = rows
            .first()
            .ok_or("Expected an InnoDB table in this database")?;
        if target.schema.as_ref().is_some_and(|s| s != schema) {
            return Err("Select a table in the current database".into());
        }
        let columns = rows
            .iter()
            .map(|(_, _, column, key, extra, datatype)| Column {
                name: column.clone(),
                primary: key == "PRI",
                generated: extra.contains(" GENERATED"),
                cast: datatype.to_ascii_lowercase(),
            })
            .collect();
        Self::new(Engine::Mysql, schema.clone(), name.clone(), columns)
    }

    // Grid writes use bound parameters and binary results. Ask the server to
    // render these columns just as it does for text-mode queries.
    fn result_columns(&self) -> String {
        self.columns
            .iter()
            .map(|column| {
                let name = self.engine.quote(&column.name);
                if !network::needs_text(&column.cast) {
                    return name;
                }
                match self.engine {
                    Engine::Postgres => format!("{name}::text AS {name}"),
                    Engine::Mysql => format!("CAST({name} AS CHAR) AS {name}"),
                }
            })
            .collect::<Vec<_>>()
            .join(", ")
    }

    fn statement(&self, line: &Line) -> Result<Statement, String> {
        let pk = &self.columns[self.primary];
        if line.primary_key.as_ref() != Some(&pk.name)
            && (line.action != "insert" || line.primary_key.is_some())
        {
            return Err("Wrong primary key for this table".into());
        }
        let params = parameters(
            line,
            |name| self.columns.iter().any(|c| c.name == name),
            |name| self.columns.iter().any(|c| c.name == name && !c.generated),
        )?;
        let mut values = Vec::new();
        let mut bind = |name: &str, value: &Value| -> Result<String, String> {
            values.push(cell(value, self.engine));
            if self.engine == Engine::Mysql {
                return Ok("?".to_string());
            }
            // Cast text bindings to the type reported by PostgreSQL, never a client-supplied type.
            let column = self
                .columns
                .iter()
                .find(|c| c.name == name)
                .ok_or("Unknown column")?;
            Ok(format!("${}::text::{}", values.len(), column.cast))
        };
        let mut names = Vec::new();
        let mut placeholders = Vec::new();
        let mut new_key = None;
        for (name, value) in params {
            names.push(self.engine.quote(name));
            placeholders.push(bind(name, value)?);
            if name == pk.name {
                new_key = cell(value, self.engine);
            }
        }
        let table = self.selector();
        let old_key = line.primary_key_value.as_ref();
        let mut sql = match line.action.as_str() {
            "insert" if names.is_empty() => {
                if self.engine == Engine::Postgres {
                    format!("INSERT INTO {table} DEFAULT VALUES")
                } else {
                    format!("INSERT INTO {table} () VALUES ()")
                }
            }
            "insert" => format!(
                "INSERT INTO {table} ({}) VALUES ({})",
                names.join(", "),
                placeholders.join(", ")
            ),
            "update" if !names.is_empty() => {
                let pairs = names
                    .iter()
                    .zip(&placeholders)
                    .map(|(name, param)| format!("{name} = {param}"))
                    .collect::<Vec<_>>();
                format!("UPDATE {table} SET {}", pairs.join(", "))
            }
            "delete" if names.is_empty() => format!("DELETE FROM {table}"),
            _ => return Err("Invalid grid action or parameters".into()),
        };
        if line.action != "insert" {
            let key = old_key.ok_or("A primary key value is required")?;
            let parameter = bind(&pk.name, key)?;
            sql.push_str(&format!(
                " WHERE {} = {parameter}",
                self.engine.quote(&pk.name)
            ));
        }
        if self.engine == Engine::Postgres {
            sql.push_str(" RETURNING ");
            sql.push_str(&self.result_columns());
        }
        Ok(Statement {
            sql,
            values,
            new_key,
        })
    }
}

struct Statement {
    sql: String,
    values: Vec<Option<String>>,
    new_key: Option<String>,
}

fn cell(value: &Value, engine: Engine) -> Option<String> {
    match value {
        Value::Null => None,
        Value::String(text) => Some(text.clone()),
        Value::Bool(value) if engine == Engine::Mysql => Some(u8::from(*value).to_string()),
        other => Some(other.to_string()),
    }
}

pub async fn metadata(db: &mut Database, sql: &str, columns: &[Value]) -> Option<Value> {
    let delimiter = if matches!(db, Database::Mysql(_)) {
        '`'
    } else {
        '"'
    };
    let (source, all) = select_source(sql, columns, delimiter)?;
    let table = match db {
        Database::Postgres(db) => Table::postgres(db, &Engine::Postgres.parse(source, true)?)
            .await
            .ok()?,
        Database::Mysql(db) => {
            let target = Engine::Mysql.parse(source, true)?;
            let table = Table::mysql(db, &target).await.ok()?;
            // information_schema only describes the permanent table. Resolve
            // the name in the editor too, before offering edits on another socket.
            let show = format!("SHOW CREATE TABLE {}", table.selector());
            let row = sqlx::query(&show).fetch_one(db).await.ok()?;
            let ddl = row.try_get_unchecked::<String, _>(1).ok()?;
            if !ddl.starts_with("CREATE TABLE ") {
                return None;
            }
            table
        }
    };
    let fields = table
        .columns
        .iter()
        .map(|c| c.name.as_str())
        .collect::<Vec<_>>();
    if !matches_columns(columns, all, &fields, fields[table.primary]) {
        return None;
    }
    let generated = table
        .columns
        .iter()
        .filter(|c| c.generated)
        .map(|c| &c.name)
        .collect::<Vec<_>>();
    Some(json!({
        "editable":true, "single_table":true, "table_id":null, "generated_columns":generated,
        "schema_name":table.schema,
        "table":{"table_name":table.name,"schema_name":table.schema,"selector":table.selector()},
        "primary":[{"attname":table.columns[table.primary].name,"attnum":table.primary+1}]
    }))
}

const ROW_ERROR: &str = "Expected one changed row. Refresh and try again.";

async fn mysql_row(db: &mut MySqlConnection, table: &Table, key: &str) -> Result<Value, String> {
    let pk = table.engine.quote(&table.columns[table.primary].name);
    let sql = format!(
        "SELECT {} FROM {} WHERE {pk}=? FOR UPDATE",
        table.result_columns(),
        table.selector()
    );
    let row = sqlx::query(&sql)
        .bind(key)
        .fetch_optional(db)
        .await
        .map_err(db_error)?
        .ok_or(ROW_ERROR)?;
    network::mysql_row(&row)
}

async fn mysql_change(
    db: &mut MySqlConnection,
    table: &Table,
    line: &Line,
) -> Result<Value, String> {
    let stmt = table.statement(line)?;
    let old_key = if line.action == "insert" {
        None
    } else {
        line.primary_key_value
            .as_ref()
            .and_then(|v| cell(v, Engine::Mysql))
    };
    // Lock before updating because MySQL can report zero affected rows for a no-op update.
    let old = if line.action != "insert" {
        Some(mysql_row(db, table, old_key.as_deref().ok_or(ROW_ERROR)?).await?)
    } else {
        None
    };
    let mut query = sqlx::query(&stmt.sql);
    for value in stmt.values {
        query = query.bind(value);
    }
    let result = query.execute(&mut *db).await.map_err(db_error)?;
    if result.rows_affected() > 1 || (line.action != "update" && result.rows_affected() != 1) {
        return Err(ROW_ERROR.into());
    }
    if line.action == "delete" {
        return old.ok_or_else(|| ROW_ERROR.to_owned());
    }
    let key = if line.action == "insert" && result.last_insert_id() != 0 {
        result.last_insert_id().to_string()
    } else {
        stmt.new_key
            .or(old_key)
            .ok_or("Missing inserted primary key")?
    };
    mysql_row(db, table, &key).await
}

pub async fn apply(db: &mut Database, lines: &[Line]) -> Result<Vec<Value>, String> {
    let first = lines.first().ok_or("No row changes supplied")?;
    if lines
        .iter()
        .any(|line| line.table_selector != first.table_selector || line.local_key.is_empty())
    {
        return Err("Expected row changes on one table".into());
    }
    let mut changes = Vec::new();
    // SQLx rolls back any uncommitted transaction when a validation or SQL error returns early.
    match db {
        Database::Postgres(db) => {
            let target = Engine::Postgres
                .parse(&first.table_selector, false)
                .ok_or("Invalid PostgreSQL table selector")?;
            let mut tx = db.begin().await.map_err(db_error)?;
            let table = Table::postgres(&mut tx, &target).await?;
            for line in lines {
                let stmt = table.statement(line)?;
                let mut query = sqlx::query(&stmt.sql);
                for value in stmt.values {
                    query = query.bind(value);
                }
                let rows = query.fetch_all(&mut *tx).await.map_err(db_error)?;
                let [row] = rows.as_slice() else {
                    return Err(ROW_ERROR.into());
                };
                let row = network::pg_row(row)?;
                changes.push(json!({"local_key":line.local_key,"state":line.action,"row":row}));
            }
            tx.commit().await.map_err(db_error)?;
        }
        Database::Mysql(db) => {
            let target = Engine::Mysql
                .parse(&first.table_selector, false)
                .ok_or("Invalid MySQL table selector")?;
            let mut tx = db.begin().await.map_err(db_error)?;
            let table = Table::mysql(&mut tx, &target).await?;
            for line in lines {
                let row = mysql_change(&mut tx, &table, line).await?;
                changes.push(json!({"local_key":line.local_key,"state":line.action,"row":row}));
            }
            tx.commit().await.map_err(db_error)?;
        }
    }
    Ok(changes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quoted_names_and_bound_grid_values() {
        for engine in [Engine::Postgres, Engine::Mysql] {
            let table = Table::new(
                engine,
                "public".into(),
                "a.\"b`c".into(),
                vec![
                    Column {
                        name: "id".into(),
                        primary: true,
                        generated: false,
                        cast: "integer".into(),
                    },
                    Column {
                        name: "select".into(),
                        primary: false,
                        generated: false,
                        cast: "text".into(),
                    },
                ],
            )
            .unwrap();
            let selector = table.selector();
            let parsed = engine.parse(&format!("{selector} LIMIT 50"), true).unwrap();
            assert_eq!(parsed.schema.as_deref(), Some("public"));
            assert_eq!(parsed.name, table.name);
            let fields = [json!({"name":"select"}),json!({"name":"id"})];
            let sql = format!(
                "SELECT {}, id FROM {selector} WHERE id = 0 ORDER BY id",
                engine.quote("select")
            );
            let delimiter = if engine == Engine::Mysql { '`' } else { '"' };
            let (source, all) = select_source(&sql, &fields, delimiter).unwrap();
            assert!(matches_columns(&fields, all, &["id","select"], "id"));
            assert_eq!(engine.parse(source, true).unwrap().name, table.name);
            assert!(
                engine
                    .parse(&format!("{selector} JOIN other"), true)
                    .is_none()
            );
            assert!(
                engine
                    .parse(&format!("{selector}; DELETE FROM other"), false)
                    .is_none()
            );
            let payload = "a 'quoted' value";
            let line: Line = serde_json::from_value(json!({
                "table_selector":selector,"primary_key":"id","primary_key_value":0,
                "local_key":"row", "action":"update",
                "params":[{"state":"ok","key":"select","value":payload}]
            }))
            .unwrap();
            let stmt = table.statement(&line).unwrap();
            assert!(!stmt.sql.contains(payload));
            assert!(stmt.sql.contains(&engine.quote("select")));
            assert_eq!(stmt.values, [Some(payload.into()), Some("0".into())]);
        }
    }
}
