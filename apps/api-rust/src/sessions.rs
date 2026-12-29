use crate::{App, Reply, error, ok};
use axum::{
    Extension, Json, Router,
    extract::{Path, Query, State, rejection::JsonRejection},
    routing::get,
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Row, SqliteConnection, sqlite::SqliteRow};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/sessions", get(list).post(create))
        .route("/sessions/{id}", get(detail).put(update))
}

#[derive(Deserialize)]
struct ListParams {
    page: Option<u32>,
    per_page: Option<u32>,
    status: Option<String>,
    filter: Option<String>,
}

#[derive(Deserialize)]
struct CreateTab {
    label: String,
    server_connection_id: i64,
    dbname: String,
    #[serde(default)]
    sql: String,
}

#[derive(Deserialize)]
struct UpdateTab {
    label: Option<String>,
    sql: Option<String>,
    status: Option<String>,
}

const SELECT: &str = "
    SELECT s.id, s.label, s.server_connection_id,
           CASE WHEN c.dbtype = 'sqlite' THEN c.dbname ELSE s.dbname END AS dbname,
           s.sql, s.status,
           s.created_at, s.updated_at, c.name AS server_name, c.dbtype AS server_dbtype,
           coalesce(n.username,'') AS server_username, coalesce(n.hostname,'') AS server_hostname
    FROM session_tabs s
    JOIN server_connections c ON c.id = s.server_connection_id AND c.user_id = s.user_id
    LEFT JOIN network_connections n ON n.server_connection_id = c.id
    WHERE s.user_id = ? AND s.deleted_at IS NULL AND c.status = 'ACTIVE'";

fn tab(row: SqliteRow) -> sqlx::Result<Value> {
    Ok(json!({
        "id": row.try_get::<i64,_>("id")?,
        "server_connection_id": row.try_get::<i64,_>("server_connection_id")?,
        "label": row.try_get::<&str,_>("label")?,
        "dbname": row.try_get::<&str,_>("dbname")?,
        "sql": row.try_get::<&str,_>("sql")?,
        "status": row.try_get::<&str,_>("status")?,
        "created_at": row.try_get::<&str,_>("created_at")?,
        "updated_at": row.try_get::<&str,_>("updated_at")?,
        "server_name": row.try_get::<&str,_>("server_name")?,
        "server_dbtype": row.try_get::<&str,_>("server_dbtype")?,
        "server_username": row.try_get::<&str,_>("server_username")?,
        "server_hostname": row.try_get::<&str,_>("server_hostname")?,
    }))
}

fn db_error(err: sqlx::Error) -> Reply {
    eprintln!("Session database error: {err}");
    error(500, "Internal server error")
}

pub(crate) async fn find_row(
    db: &mut SqliteConnection,
    user: i64,
    id: i64,
) -> Result<SqliteRow, Reply> {
    sqlx::query(&format!("{SELECT} AND s.id = ?"))
        .bind(user)
        .bind(id)
        .fetch_optional(db)
        .await
        .map_err(db_error)?
        .ok_or_else(|| error(404, "Session not found"))
}

async fn find(db: &mut SqliteConnection, user: i64, id: i64) -> Result<Reply, Reply> {
    let row = find_row(db, user, id).await?;
    Ok(ok(tab(row).map_err(db_error)?, "Ok"))
}

async fn detail(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
) -> Result<Reply, Reply> {
    let mut db = app.db.acquire().await.map_err(db_error)?;
    find(&mut db, user, id).await
}

async fn list(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Query(params): Query<ListParams>,
) -> Result<Reply, Reply> {
    let page = params.page.unwrap_or(1).max(1);
    let per_page = params.per_page.unwrap_or(10).clamp(1, 100);
    let offset = i64::from(page - 1) * i64::from(per_page);
    let status = params.status.unwrap_or_default();
    let filter = format!("%{}%", params.filter.unwrap_or_default());
    let rows = sqlx::query(&format!(
        "{SELECT} AND (? = '' OR s.status = ?) AND (s.label LIKE ? OR s.sql LIKE ?)
         ORDER BY s.id DESC LIMIT ? OFFSET ?"
    ))
    .bind(user)
    .bind(&status)
    .bind(&status)
    .bind(&filter)
    .bind(&filter)
    .bind(i64::from(per_page))
    .bind(offset)
    .fetch_all(&app.db)
    .await
    .map_err(db_error)?;
    let data = rows
        .into_iter()
        .map(tab)
        .collect::<sqlx::Result<Vec<_>>>()
        .map_err(db_error)?;
    Ok(ok(
        json!({"data":data, "page":page, "per_page":per_page}),
        "Ok",
    ))
}

fn valid_label(label: &str) -> bool {
    label.trim().chars().count() >= 2
}

async fn create(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    body: Result<Json<CreateTab>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid session request"))?;
    if !valid_label(&input.label) {
        return Err(error(400, "Invalid session label"));
    }
    let mut tx = app.db.begin().await.map_err(db_error)?;
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO session_tabs (user_id, server_connection_id, label, dbname, sql)
         SELECT user_id, id, ?, CASE WHEN dbtype = 'sqlite' THEN dbname ELSE ? END, ?
         FROM server_connections
         WHERE id = ? AND user_id = ? AND status = 'ACTIVE' RETURNING id",
    )
    .bind(input.label.trim())
    .bind(input.dbname)
    .bind(input.sql)
    .bind(input.server_connection_id)
    .bind(user)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_error)?
    .ok_or_else(|| error(404, "Connection not found"))?;
    let result = find(&mut tx, user, id).await?;
    tx.commit().await.map_err(db_error)?;
    Ok(result)
}

async fn update(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
    body: Result<Json<UpdateTab>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid session request"))?;
    if input
        .label
        .as_deref()
        .is_some_and(|label| !valid_label(label))
    {
        return Err(error(400, "Invalid session label"));
    }
    if !matches!(input.status.as_deref(), None | Some("ACTIVE" | "ARCHIVE")) {
        return Err(error(400, "Invalid session status"));
    }
    let mut tx = app.db.begin().await.map_err(db_error)?;
    let result = sqlx::query(
        "UPDATE session_tabs SET label = COALESCE(?, label), sql = COALESCE(?, sql),
             status = COALESCE(?, status), updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL
           AND server_connection_id IN (SELECT id FROM server_connections WHERE user_id = ? AND status = 'ACTIVE')",
    )
    .bind(input.label.as_deref().map(str::trim))
    .bind(input.sql)
    .bind(input.status)
    .bind(id)
    .bind(user)
    .bind(user)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    if result.rows_affected() == 0 {
        return Err(error(404, "Session not found"));
    }
    let result = find(&mut tx, user, id).await?;
    tx.commit().await.map_err(db_error)?;
    Ok(result)
}
