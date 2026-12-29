use crate::{App, Reply, error, ok};
use axum::{
    Extension,
    extract::{Query, State, rejection::QueryRejection},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

#[derive(Deserialize)]
pub struct Metadata {
    #[serde(default)]
    tab_id: Value,
    pub(crate) connection_id: Option<String>,
    pub(crate) dbname: Option<String>,
}

// Query execution must still work for clients that do not have a tab or if history storage fails.
pub async fn start(
    db: &SqlitePool,
    user: i64,
    server: i64,
    sql: &str,
    metadata: &Metadata,
) -> Option<i64> {
    let tab = match &metadata.tab_id {
        Value::String(id) if !id.trim().is_empty() => id.trim().to_owned(),
        Value::Number(id) if id.is_i64() || id.is_u64() => id.to_string(),
        _ => return None,
    };
    sqlx::query_scalar(
        "INSERT INTO query_history(user_id, tab_id, sql, server_connection_id,
            connection_id, dbname, submitted_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, CAST(unixepoch('subsec') * 1000 AS INTEGER)) RETURNING id",
    )
    .bind(user)
    .bind(tab)
    .bind(sql)
    .bind(server)
    .bind(metadata.connection_id.as_deref())
    .bind(metadata.dbname.as_deref())
    .fetch_one(db)
    .await
    .inspect_err(|err| eprintln!("Could not record query history: {err}"))
    .ok()
}

pub async fn finish(db: &SqlitePool, id: i64, failure: Option<&str>) {
    let status = if failure.is_some() {
        "failed"
    } else {
        "success"
    };
    if let Err(err) = sqlx::query(
        "UPDATE query_history SET status = ?, error_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(status)
    .bind(failure)
    .bind(id)
    .execute(db)
    .await
    {
        eprintln!("Could not update query history: {err}");
    }
}

#[derive(Deserialize)]
pub struct Params {
    tab_id: String,
    page: Option<u32>,
    per_page: Option<u32>,
}

fn item(row: SqliteRow) -> sqlx::Result<Value> {
    Ok(json!({
        "id": row.try_get::<i64,_>("id")?,
        "tab_id": row.try_get::<&str,_>("tab_id")?,
        "sql": row.try_get::<&str,_>("sql")?,
        "server_connection_id": row.try_get::<i64,_>("server_connection_id")?,
        "connection_id": row.try_get::<Option<&str>,_>("connection_id")?,
        "dbname": row.try_get::<Option<&str>,_>("dbname")?,
        "submitted_at_ms": row.try_get::<i64,_>("submitted_at_ms")?,
        "status": row.try_get::<&str,_>("status")?,
        "error_message": row.try_get::<Option<&str>,_>("error_message")?,
    }))
}

pub async fn list(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    params: Result<Query<Params>, QueryRejection>,
) -> Result<Reply, Reply> {
    let Query(params) = params.map_err(|_| error(400, "Invalid history parameters"))?;
    let tab = params.tab_id.trim();
    if tab.is_empty() {
        return Err(error(400, "Invalid tab_id"));
    }
    let page = params.page.unwrap_or(1).max(1);
    let per_page = params.per_page.unwrap_or(10).clamp(1, 100);
    let data = sqlx::query(
        "SELECT id, tab_id, sql, server_connection_id, connection_id, dbname, submitted_at_ms, status, error_message
         FROM query_history WHERE user_id = ? AND tab_id = ? AND deleted_at IS NULL
         ORDER BY id DESC LIMIT ? OFFSET ?",
    )
    .bind(user)
    .bind(tab)
    .bind(i64::from(per_page))
    .bind(i64::from(page - 1) * i64::from(per_page))
    .try_map(item)
    .fetch_all(&app.db)
    .await
    .map_err(|err| {
        eprintln!("Could not load query history: {err}");
        error(500, "Internal server error")
    })?;
    Ok(ok(
        json!({"data":data, "page":page, "per_page":per_page}),
        "Ok",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::Config, query};
    use axum::Json;
    use sqlx::sqlite::SqlitePoolOptions;
    use std::fs;

    async fn run(app: &App, user: i64, tab: Value, sql: &str) -> Result<Reply, Reply> {
        let body = json!({
            "server_connection_id":1, "connection_id":"runtime", "dbname":"test.db",
            "sql":sql, "tab_id":tab
        });
        query::query(
            State(app.clone()),
            Extension(user),
            Default::default(),
            Ok(Json(serde_json::from_value(body).unwrap())),
        )
        .await
    }

    async fn page(app: &App, user: i64, tab: &str, number: u32) -> Value {
        let params = Params {
            tab_id: tab.to_owned(),
            page: Some(number),
            per_page: Some(1),
        };
        let Json(response) = list(State(app.clone()), Extension(user), Ok(Query(params)))
            .await
            .unwrap();
        response["data"].clone()
    }

    #[tokio::test]
    async fn records_outcomes_in_each_users_tab_in_reverse_order() {
        let db = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("schema.sql"))
            .execute(&db)
            .await
            .unwrap();
        crate::connections::upgrade(&db).await.unwrap();
        sqlx::raw_sql(include_str!("history.sql"))
            .execute(&db)
            .await
            .unwrap();
        let path =
            std::env::temp_dir().join(format!("thoughts-history-{}.db", rand::random::<u128>()));
        fs::File::create_new(&path).unwrap();
        sqlx::query(
            "INSERT INTO users(name,email,password_hash) VALUES ('a','a','unused'),('b','b','unused')",
        ).execute(&db).await.unwrap();
        sqlx::query("INSERT INTO server_connections(user_id,name,dbname) VALUES (1,'Test',?)")
            .bind(path.to_str().unwrap())
            .execute(&db)
            .await
            .unwrap();
        let app = App {
            db,
            config: Config::default(),
            registration_limit: 1,
            editors: Default::default(),
            password_slots: std::sync::Arc::new(tokio::sync::Semaphore::new(1)),
        };

        assert!(run(&app, 1, json!(42), "SELECT 1").await.is_ok());
        assert!(run(&app, 1, json!("42"), "INVALID SQL").await.is_err());
        assert!(run(&app, 1, json!("other"), "SELECT 2").await.is_ok());
        assert!(run(&app, 2, json!(42), "SELECT 3").await.is_err());
        assert!(run(&app, 1, Value::Null, "SELECT 4").await.is_ok());

        let failed = page(&app, 1, "42", 1).await;
        let row = &failed["data"][0];
        assert_eq!(row["status"], "failed");
        assert_eq!(row["sql"], "INVALID SQL");
        assert!(row["error_message"].is_string());
        assert_eq!(failed["per_page"], 1);

        let older = page(&app, 1, "42", 2).await;
        let row = &older["data"][0];
        assert_eq!(older["page"], 2);
        assert_eq!(row["sql"], "SELECT 1");
        assert_eq!(row["tab_id"], "42");
        assert_eq!(row["connection_id"], "runtime");
        assert_eq!(row["status"], "success");
        assert!(row["submitted_at_ms"].as_i64().unwrap() > 1_000_000_000_000);
        assert!(row["error_message"].is_null());
        assert_eq!(page(&app, 1, "42", 3).await["data"], json!([]));
        assert_eq!(
            page(&app, 2, "42", 1).await["data"][0]["error_message"],
            "Connection not found"
        );
        assert_eq!(page(&app, 2, "other", 1).await["data"], json!([]));

        fs::remove_file(path).unwrap();
    }
}
