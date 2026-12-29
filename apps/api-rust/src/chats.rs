use crate::{App, Reply, error, ok};
use axum::{
    Extension, Json, Router,
    extract::{Path, Query, State, rejection::JsonRejection},
    routing::{delete, get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Row, sqlite::SqliteRow};
use uuid::Uuid;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/generate", get(list))
        .route("/generate/", get(list))
        .route("/generate/resume", post(resume))
        .route("/generate/chats/{id}", delete(clear))
}

#[derive(Deserialize)]
struct Resume {
    session_id: Value,
}

pub fn tab_id(value: &Value) -> Result<i64, Reply> {
    match value {
        Value::String(id) => id.parse().ok(),
        value => value.as_i64(),
    }
    .filter(|id| *id > 0)
    .ok_or_else(|| error(400, "Invalid session ID"))
}

pub async fn save(
    db: &sqlx::SqlitePool,
    user: i64,
    chat: &str,
    id: &str,
    role: &str,
    parts: &[Value],
) -> Result<i64, Reply> {
    let mut tx = db.begin().await.map_err(db_error)?;
    let updated = sqlx::query(
        "UPDATE chats SET updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND user_id=? AND status='ACTIVE' AND deleted_at IS NULL",
    )
    .bind(chat)
    .bind(user)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    if updated.rows_affected() == 0 {
        return Err(error(404, "Chat not found"));
    }
    // Retries can reuse a user message ID, but must never overwrite a different chat or role.
    let saved = sqlx::query_scalar::<_, i64>(
        "INSERT INTO chat_messages (chat_id, message_id, role, parts_json) VALUES (?,?,?,?)
         ON CONFLICT(message_id) DO UPDATE SET updated_at=CURRENT_TIMESTAMP
         WHERE chat_id=excluded.chat_id AND role=excluded.role AND parts_json=excluded.parts_json
         AND deleted_at IS NULL RETURNING id",
    )
    .bind(chat)
    .bind(id)
    .bind(role)
    .bind(json!(parts).to_string())
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_error)?
    .ok_or_else(|| error(409, "Message ID already in use"))?;
    tx.commit().await.map_err(db_error)?;
    Ok(saved)
}

pub async fn messages(
    db: &mut sqlx::SqliteConnection,
    user: i64,
    chat_id: &str,
    through: i64,
    limit: i64,
) -> Result<Vec<Value>, Reply> {
    let rows: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT m.message_id, m.role, m.parts_json FROM chat_messages m
         JOIN chats c ON c.id=m.chat_id
         WHERE c.user_id=? AND c.id=? AND c.deleted_at IS NULL AND c.status='ACTIVE'
           AND m.deleted_at IS NULL AND m.id <= ? ORDER BY m.id DESC LIMIT ?",
    )
    .bind(user)
    .bind(chat_id)
    .bind(through)
    .bind(limit)
    .fetch_all(db)
    .await
    .map_err(db_error)?;
    Ok(rows
        .into_iter()
        .rev()
        .filter_map(|(id, role, raw)| {
            let parts = serde_json::from_str::<Vec<Value>>(&raw).ok()?;
            Some(json!({"id":id,"role":role,"parts":parts}))
        })
        .collect())
}

#[derive(Deserialize)]
struct Options {
    limit: Option<i64>,
}

fn db_error(err: sqlx::Error) -> Reply {
    eprintln!("Chat database error: {err}");
    error(500, "Could not access chat history")
}

fn chat(row: &SqliteRow) -> Value {
    json!({
        "id": row.get::<&str,_>("id"),
        "user_id": row.get::<i64,_>("user_id"),
        "session_id": row.get::<i64,_>("session_id"),
        "title": row.get::<Option<&str>,_>("title"),
        "status": row.get::<&str,_>("status"),
        "created_at": row.get::<&str,_>("created_at"),
        "updated_at": row.get::<&str,_>("updated_at"),
        "deleted_at": null
    })
}

async fn list(State(app): State<App>, Extension(user): Extension<i64>) -> Result<Reply, Reply> {
    let rows = sqlx::query(
        "SELECT * FROM chats WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY updated_at DESC, rowid DESC",
    )
    .bind(user)
    .fetch_all(&app.db)
    .await
    .map_err(db_error)?;
    Ok(ok(Value::Array(rows.iter().map(chat).collect()), "Ok"))
}

async fn resume(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Query(options): Query<Options>,
    body: Result<Json<Resume>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid session ID"))?;
    // React passes the saved tab ID as a string.
    let tab = tab_id(&input.session_id)?;

    // Serialize concurrent resumes so both requests get the same new chat.
    let mut tx = app
        .db
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(db_error)?;
    crate::sessions::find_row(&mut tx, user, tab).await?;

    let current = sqlx::query(
        "SELECT * FROM chats WHERE session_id = ? AND user_id = ?
         AND status = 'ACTIVE' AND deleted_at IS NULL ORDER BY updated_at DESC, rowid DESC LIMIT 1",
    )
    .bind(tab)
    .bind(user)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_error)?;
    let row = match current {
        Some(row) => row,
        None => sqlx::query(
            "INSERT INTO chats(id, user_id, session_id, title) VALUES (?, ?, ?, 'New chat') RETURNING *",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(user)
        .bind(tab)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_error)?,
    };
    let total: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM chats WHERE session_id = ? AND user_id = ? AND deleted_at IS NULL",
    )
    .bind(tab)
    .bind(user)
    .fetch_one(&mut *tx)
    .await
    .map_err(db_error)?;

    let messages = messages(
        &mut tx,
        user,
        row.get::<&str, _>("id"),
        i64::MAX,
        options.limit.unwrap_or(50).clamp(1, 200),
    )
    .await?;
    tx.commit().await.map_err(db_error)?;
    Ok(ok(
        json!({"chat":chat(&row),"messages":messages,"total_chats":total}),
        "Chat",
    ))
}

async fn clear(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<String>,
) -> Result<Reply, Reply> {
    let result = sqlx::query(
        "UPDATE chats SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
    )
    .bind(id)
    .bind(user)
    .execute(&app.db)
    .await
    .map_err(db_error)?;
    if result.rows_affected() == 0 {
        return Err(error(404, "Chat not found"));
    }
    Ok(ok(Value::Null, "Chat deleted"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;

    async fn open(app: &App, user: i64) -> Result<Value, Reply> {
        let result = resume(
            State(app.clone()),
            Extension(user),
            Query(Options { limit: Some(2) }),
            Ok(Json(Resume {
                session_id: json!("1"),
            })),
        )
        .await?;
        Ok(result.0["data"].clone())
    }

    #[tokio::test]
    async fn resumes_once_per_tab_and_clears_only_for_the_owner() -> sqlx::Result<()> {
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        sqlx::raw_sql(concat!(
            include_str!("schema.sql"), include_str!("network.sql"), include_str!("sessions.sql"), include_str!("chats.sql"),
            "INSERT INTO users(name,email,password_hash) VALUES('a','a','x'),('b','b','x');
             INSERT INTO server_connections(user_id,name,dbname) VALUES(1,'Test','test.db');
             INSERT INTO session_tabs(user_id,server_connection_id,label,dbname) VALUES(1,1,'Tab','test.db');"
        )).execute(&db).await?;
        let app = App {
            db,
            config: Config::default(),
            registration_limit: 1,
            editors: Default::default(),
            password_slots: std::sync::Arc::new(tokio::sync::Semaphore::new(1)),
        };
        let (a, b) = tokio::join!(open(&app, 1), open(&app, 1));
        let first = a.unwrap();
        assert_eq!(first, b.unwrap());
        assert_eq!(first["total_chats"], 1);
        let id = first["chat"]["id"].as_str().unwrap();
        for message in ["one", "two", "three"] {
            sqlx::query("INSERT INTO chat_messages(chat_id,message_id,role,parts_json) VALUES(?,?,'user',?)")
                .bind(id).bind(message).bind(json!([{"type":"text","text":message}]).to_string())
                .execute(&app.db).await?;
        }
        let data = open(&app, 1).await.unwrap();
        assert_eq!(data["messages"][0]["id"], "two");
        assert_eq!(data["messages"][1]["parts"][0]["text"], "three");
        assert_eq!(open(&app, 2).await.unwrap_err().0["status"], 404);
        let clear_as = |user| clear(State(app.clone()), Extension(user), Path(id.to_owned()));
        assert_eq!(clear_as(2).await.unwrap_err().0["status"], 404);
        assert_eq!(clear_as(1).await.unwrap().0["success"], true);
        let next = open(&app, 1).await.unwrap();
        assert_ne!(next["chat"]["id"], id);
        assert_eq!(next["messages"], json!([]));
        assert_eq!(next["total_chats"], 1);
        Ok(())
    }
}
