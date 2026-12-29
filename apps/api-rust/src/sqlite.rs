//! SQLite files selected by the user. Never use the API's account database here.
use axum::body::Body;
use futures_util::TryStreamExt;
use libsqlite3_sys as ffi;
use serde_json::{Value, json};
use sqlx::{
    Column, ConnectOptions, Connection, Either, Executor, Row, Statement, TypeInfo, ValueRef,
    sqlite::{SqliteConnectOptions, SqliteConnection, SqliteRow, SqliteStatement},
};
use std::{
    ffi::{CStr, c_char, c_int, c_void},
    io,
    path::Path,
    ptr,
    time::{Duration, Instant},
};
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

const MAX_ROWS: usize = 100;
const MAX_PREVIEW_BYTES: usize = 8 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(20);

pub(crate) async fn open(path: &Path, read_only: bool) -> Result<SqliteConnection, String> {
    let mut db = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(false)
        .read_only(read_only)
        .pragma("trusted_schema", "OFF")
        .busy_timeout(Duration::from_secs(5))
        .row_buffer_size(2)
        .connect()
        .await
        .map_err(message)?;
    let start = Instant::now();
    db.lock_handle()
        .await
        .map_err(message)?
        .set_progress_handler(10_000, move || start.elapsed() < TIMEOUT);
    Ok(db)
}

fn message(error: sqlx::Error) -> String {
    match error {
        sqlx::Error::Database(err) => err.message().to_owned(),
        _ => error.to_string(),
    }
}

pub async fn tables(path: &Path) -> Result<Vec<(String, String)>, String> {
    let mut db = open(path, true).await?;
    sqlx::query_as(
        "SELECT name, type FROM main.sqlite_schema
         WHERE type IN ('table', 'view') AND name NOT GLOB 'sqlite_*' ORDER BY name",
    )
    .fetch_all(&mut db)
    .await
    .map_err(message)
}

pub async fn columns(path: &Path, table: &str) -> Result<Vec<(String, String)>, String> {
    let mut db = open(path, true).await?;
    sqlx::query_as(
        "SELECT name, type FROM pragma_table_xinfo(?, 'main') WHERE hidden != 1 ORDER BY cid",
    )
    .bind(table)
    .fetch_all(&mut db)
    .await
    .map_err(message)
}

// SQLite calls this during preparation, including for SQL in views and triggers.
unsafe extern "C" fn authorize(
    _: *mut c_void,
    action: c_int,
    _: *const c_char,
    function: *const c_char,
    _: *const c_char,
    _: *const c_char,
) -> c_int {
    match action {
        ffi::SQLITE_ATTACH
        | ffi::SQLITE_DETACH
        | ffi::SQLITE_PRAGMA
        | ffi::SQLITE_TRANSACTION
        | ffi::SQLITE_SAVEPOINT
        | ffi::SQLITE_CREATE_VTABLE
        | ffi::SQLITE_DROP_VTABLE => ffi::SQLITE_DENY,
        ffi::SQLITE_FUNCTION if !function.is_null() => {
            // SAFETY: SQLite supplies a NUL-terminated function name valid for this call.
            let name = unsafe { CStr::from_ptr(function) }.to_bytes();
            if ["load_extension", "readfile", "writefile"]
                .iter()
                .any(|s| name.eq_ignore_ascii_case(s.as_bytes()))
            {
                return ffi::SQLITE_DENY;
            }
            ffi::SQLITE_OK
        }
        _ => ffi::SQLITE_OK,
    }
}

async fn restrict(db: &mut SqliteConnection) -> Result<(), String> {
    db.clear_cached_statements().await.map_err(message)?;
    let mut lock = db.lock_handle().await.map_err(message)?;
    let handle = lock.as_raw_handle().as_ptr();
    // SAFETY: SQLx suspends its worker while the handle is locked. The callback
    // has static lifetime, retains no state and never dereferences the context.
    let rc = unsafe {
        ffi::sqlite3_limit(handle, ffi::SQLITE_LIMIT_ATTACHED, 0);
        ffi::sqlite3_limit(handle, ffi::SQLITE_LIMIT_LENGTH, MAX_PREVIEW_BYTES as c_int);
        ffi::sqlite3_set_authorizer(handle, Some(authorize), ptr::null_mut())
    };
    if rc != ffi::SQLITE_OK {
        return Err("Could not restrict SQLite connection".into());
    }
    Ok(())
}

async fn check_statement(db: &mut SqliteConnection) -> Result<bool, String> {
    let mut lock = db.lock_handle().await.map_err(message)?;
    let handle = lock.as_raw_handle().as_ptr();
    // SAFETY: The connection is private to this request. SQLx prepared all
    // statements after we cleared its cache and cannot free them under lock.
    unsafe {
        let statement = ffi::sqlite3_next_stmt(handle, ptr::null_mut());
        if statement.is_null() || !ffi::sqlite3_next_stmt(handle, statement).is_null() {
            return Err("Run one SQLite statement at a time".into());
        }
        Ok(ffi::sqlite3_stmt_readonly(statement) != 0)
    }
}

pub(crate) fn cell(row: &SqliteRow, index: usize) -> Result<Value, sqlx::Error> {
    let raw = row.try_get_raw(index)?;
    if raw.is_null() {
        return Ok(Value::Null);
    }
    Ok(match raw.type_info().name() {
        "INTEGER" => {
            let n = row.try_get::<i64, _>(index)?;
            if n.unsigned_abs() > 9_007_199_254_740_991 {
                Value::String(n.to_string())
            } else {
                Value::from(n)
            }
        }
        "REAL" => Value::from(row.try_get::<f64, _>(index)?),
        "BLOB" => {
            let bytes = row.try_get::<&[u8], _>(index)?;
            Value::String(format!("[BLOB: {} bytes]", bytes.len()))
        }
        _ => Value::from(row.try_get::<&str, _>(index)?),
    })
}

async fn prepare<'q>(
    db: &mut SqliteConnection,
    sql: &'q str,
    read_only: bool,
) -> Result<(SqliteStatement<'q>, bool), String> {
    restrict(db).await?;
    let statement = db.prepare(sql).await.map_err(message)?;
    let is_read = check_statement(db).await?;
    if read_only && !is_read {
        return Err("This connection is read-only".into());
    }
    Ok((statement, is_read))
}

pub async fn query(path: &Path, sql: &str, read_only: bool) -> Result<Value, String> {
    let started = Instant::now();
    let mut db = open(path, read_only).await?;
    let (statement, is_read) = prepare(&mut db, sql, read_only).await?;
    let mut columns = statement
        .columns()
        .iter()
        .map(|c| json!({"name": c.name(), "typename": c.type_info().name()}))
        .collect::<Vec<_>>();
    let mut rows = Vec::new();
    let mut preview_bytes = 0;
    let mut truncated = false;
    let mut affected = 0;
    let mut stream = db.fetch_many(sqlx::query(sql));
    while let Some(item) = stream.try_next().await.map_err(message)? {
        match item {
            Either::Left(done) => affected = done.rows_affected(),
            Either::Right(row) if !truncated => {
                if rows.len() == MAX_ROWS {
                    truncated = true;
                    if is_read {
                        break;
                    }
                    continue;
                }
                let mut record = serde_json::Map::new();
                for (i, column) in columns.iter_mut().enumerate() {
                    let raw = row.try_get_raw(i).map_err(message)?;
                    let ty = raw.type_info();
                    if column["typename"] == "NULL" || ty.name() == "BLOB" {
                        column["typename"] = Value::from(ty.name());
                    }
                    let name = row.try_column(i).map_err(message)?.name();
                    let value = cell(&row, i).map_err(message)?;
                    preview_bytes += name.len() + value.as_str().map_or(16, str::len);
                    if preview_bytes > MAX_PREVIEW_BYTES {
                        truncated = true;
                        break;
                    }
                    record.insert(name.to_owned(), value);
                }
                if !truncated {
                    rows.push(Value::Object(record));
                } else if is_read {
                    break;
                }
            }
            _ => {} // Drain writes with RETURNING so SQLite finishes the statement.
        }
    }
    drop(stream);
    let mut metadata = json!({"editable": false, "single_table": false, "table_id": null,
        "schema_name": null, "table": null, "primary": []});
    // Keep the user SQL authorizer installed. Only application-controlled
    // metadata queries can use PRAGMAs on this separate read-only connection.
    if !read_only
        && is_read
        && let Ok(mut inspect) = open(path, true).await
        && let Some(grid) = crate::grid::metadata(&mut inspect, sql, &columns).await
    {
        metadata = grid;
    }
    let message = if truncated {
        format!("Query completed. Preview limited to {} rows.", rows.len())
    } else {
        "Query completed successfully.".into()
    };
    Ok(json!({
        "columns": columns, "fields": [], "rows": rows, "sql": sql,
        "message": message, "error": false, "truncated": truncated,
        "timing_ms": started.elapsed().as_secs_f64() * 1000.0,
        "affected_rows": (!is_read).then_some(affected),
        "metadata": metadata
    }))
}

type CsvSender = mpsc::Sender<io::Result<Vec<u8>>>;

fn csv_writer() -> csv::Writer<Vec<u8>> {
    csv::WriterBuilder::new()
        .terminator(csv::Terminator::CRLF)
        .from_writer(Vec::new())
}

fn csv_field(row: &SqliteRow, index: usize) -> Result<String, sqlx::Error> {
    let raw = row.try_get_raw(index)?;
    if raw.is_null() {
        return Ok(String::new());
    }
    Ok(match raw.type_info().name() {
        "INTEGER" => row.try_get::<i64, _>(index)?.to_string(),
        "REAL" => row.try_get::<f64, _>(index)?.to_string(),
        "BLOB" => {
            const HEX: &[u8] = b"0123456789ABCDEF";
            let bytes = row.try_get::<&[u8], _>(index)?;
            let mut text = String::with_capacity(3 + 2 * bytes.len());
            text.push_str("X'");
            for &byte in bytes {
                text.push(HEX[usize::from(byte >> 4)] as char);
                text.push(HEX[usize::from(byte & 15)] as char);
            }
            text.push('\'');
            text
        }
        _ => row.try_get::<String, _>(index)?,
    })
}

async fn stream_csv(
    db: &mut SqliteConnection,
    sql: &str,
    mut writer: csv::Writer<Vec<u8>>,
    tx: &CsvSender,
) -> io::Result<()> {
    let mut rows = db.fetch(sqlx::query(sql));
    loop {
        // Only time the database work. Waiting for the downloader is backpressure.
        let row = tokio::select! {
            _ = tx.closed() => return Ok(()),
            next = tokio::time::timeout(TIMEOUT, rows.try_next()) => next?.map_err(io::Error::other)?,
        };
        if let Some(row) = &row {
            for i in 0..row.len() {
                writer.write_field(csv_field(row, i).map_err(io::Error::other)?)?;
            }
            writer.write_record(None::<&[u8]>)?;
            if writer.get_ref().len() < 64 * 1024 {
                continue;
            }
        }
        let chunk = writer.into_inner().map_err(|e| e.into_error())?;
        if chunk.is_empty() || tx.send(Ok(chunk)).await.is_err() || row.is_none() {
            return Ok(());
        }
        writer = csv_writer();
    }
}

pub async fn export(path: &Path, sql: &str) -> Result<Body, String> {
    let mut db = open(path, true).await?;
    let (statement, _) = prepare(&mut db, sql, true).await?;
    if statement.columns().is_empty() {
        return Err("Export requires a query with result columns".into());
    }
    let mut writer = csv_writer();
    writer
        .write_record(statement.columns().iter().map(Column::name))
        .map_err(|e| e.to_string())?;
    let (tx, rx) = mpsc::channel(2);
    let sender = tx.downgrade();
    // Interrupt long-running SQLite work when the client or producer goes away.
    db.lock_handle()
        .await
        .map_err(message)?
        .set_progress_handler(10_000, move || {
            sender.upgrade().is_some_and(|tx| !tx.is_closed())
        });
    let sql = sql.to_owned();
    tokio::spawn(async move {
        if let Err(error) = stream_csv(&mut db, &sql, writer, &tx).await {
            let _ = tx.send(Err(error)).await;
        }
    });
    Ok(Body::from_stream(ReceiverStream::new(rx)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    async fn create_db() -> PathBuf {
        let path = std::env::temp_dir().join(format!("thoughts-{}.db", rand::random::<u128>()));
        let mut db = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .connect()
            .await
            .unwrap();
        db.execute("CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT)")
            .await
            .unwrap();
        db.close().await.unwrap();
        path
    }

    #[tokio::test]
    async fn browses_and_queries_sqlite() {
        let path = create_db().await;
        assert_eq!(
            tables(&path).await.unwrap(),
            [("items".into(), "table".into())]
        );
        assert_eq!(
            columns(&path, "items").await.unwrap(),
            [
                ("id".into(), "INTEGER".into()),
                ("name".into(), "TEXT".into())
            ]
        );
        let empty = query(&path, "SELECT * FROM items", true).await.unwrap();
        assert_eq!(empty["columns"][0]["name"], "id");
        assert!(empty["affected_rows"].is_null());
        let inserted = query(&path, "INSERT INTO items(name) VALUES ('a;b')", false)
            .await
            .unwrap();
        assert_eq!(inserted["affected_rows"], 1);
        let read = query(&path,"SELECT id, name, NULL AS missing, 1.5 AS score, 9223372036854775807 AS big FROM items;",true).await.unwrap();
        assert_eq!(
            read["rows"],
            json!([{"id":1, "name":"a;b", "missing":null, "score":1.5, "big":"9223372036854775807"}])
        );
        let preview = query(&path,"WITH RECURSIVE tally(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM tally WHERE n<500) SELECT n FROM tally", true).await.unwrap();
        assert_eq!(preview["rows"].as_array().unwrap().len(), MAX_ROWS);
        assert_eq!(preview["truncated"], true);
        std::fs::remove_file(path).unwrap();
    }

    #[tokio::test]
    async fn export_streams_all_rows_and_escapes_fields() {
        let path = create_db().await;
        let sql = r#"WITH RECURSIVE tally(n) AS (
            SELECT 1 UNION ALL SELECT n+1 FROM tally WHERE n<3000
        ) SELECT n AS "no,.", 'a,"b"' || char(10) || 'c' AS text,
          NULL AS missing, X'00FF' AS bytes FROM tally"#;
        let body = export(&path, sql).await.unwrap();
        let bytes = axum::body::to_bytes(body, 512 * 1024).await.unwrap();
        let output = std::str::from_utf8(&bytes).unwrap();
        assert!(
            output.starts_with("\"no,.\",text,missing,bytes\r\n1,\"a,\"\"b\"\"\nc\",,X'00FF'\r\n")
        );
        let mut reader = csv::Reader::from_reader(bytes.as_ref());
        let records = reader.records().collect::<Result<Vec<_>, _>>().unwrap();
        assert_eq!(records.len(), 3000);
        assert_eq!(&records[2999][0], "3000");
        assert_eq!(&records[2999][1], "a,\"b\"\nc");
        let empty = export(&path, "SELECT id, name FROM items").await.unwrap();
        let header = axum::body::to_bytes(empty, 1024).await.unwrap();
        assert_eq!(header.as_ref(), b"id,name\r\n");
        std::fs::remove_file(path).unwrap();
    }

    #[tokio::test]
    async fn export_rejects_writes_and_multiple_statements() {
        let path = create_db().await;
        for sql in [
            "INSERT INTO items DEFAULT VALUES RETURNING id",
            "DROP TABLE items",
            "SELECT 1; SELECT 2",
            "ATTACH ':memory:' AS other",
        ] {
            assert!(export(&path, sql).await.is_err(), "{sql}");
        }
        std::fs::remove_file(path).unwrap();
    }

    #[tokio::test]
    async fn refuses_unauthorized_operations_and_partial_batches() {
        let path = create_db().await;
        assert!(
            query(&path, "INSERT INTO items DEFAULT VALUES", true)
                .await
                .is_err()
        );
        for sql in [
            "ATTACH ':memory:' AS other",
            "PRAGMA writable_schema=ON",
            "SELECT load_extension('unused')",
            "INSERT INTO items DEFAULT VALUES; SELECT 2",
        ] {
            assert!(query(&path, sql, false).await.is_err(), "{sql}");
        }
        let read = query(&path, "SELECT * FROM items", true).await.unwrap();
        assert_eq!(read["rows"], json!([]));
        std::fs::remove_file(path).unwrap();
    }
}
