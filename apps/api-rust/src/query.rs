use crate::editor::disconnected;
use crate::{App, Reply, connections, error, history, network, ok, sqlite};
use axum::http::HeaderMap;
use axum::{
    Extension, Json,
    extract::{State, rejection::JsonRejection},
};
use serde::Deserialize;
use serde_json::json;
use std::path::Path;

#[derive(Deserialize)]
pub struct Input {
    server_connection_id: i64,
    sql: Option<String>,
    #[serde(default)]
    renew: bool,
    #[serde(flatten)]
    history: history::Metadata,
}

pub async fn connect(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    headers: HeaderMap,
    body: Result<Json<Input>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid connection"))?;
    let profile = connections::profile(&app, user, input.server_connection_id).await?;
    let database = profile.database_name(input.history.dbname.as_deref());
    let previous = input.history.connection_id.as_deref();
    let id = if profile.dbtype == "sqlite" {
        sqlite::tables(Path::new(database))
            .await
            .map_err(|_| error(503, "Could not open SQLite database"))?;
        previous
            .filter(|id| !input.renew && !id.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string())
    } else {
        app.editors
            .connect(
                &headers,
                input.server_connection_id,
                previous,
                input.renew,
                &profile,
                database,
            )
            .await?
    };
    Ok(ok(json!({"connection_id":id}), "Connected to database"))
}

pub async fn query(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    headers: HeaderMap,
    body: Result<Json<Input>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid query"))?;
    let sql = input.sql.ok_or_else(|| error(400, "Missing SQL"))?;
    let id = history::start(
        &app.db,
        user,
        input.server_connection_id,
        &sql,
        &input.history,
    )
    .await;
    let result = execute(
        &app,
        user,
        input.server_connection_id,
        &headers,
        &input.history,
        &sql,
    )
    .await;
    if let Some(id) = id {
        let failure = result.as_ref().err().map(|reply| {
            reply.0["message"]
                .as_str()
                .unwrap_or("Query execution failed")
        });
        history::finish(&app.db, id, failure).await;
    }
    result
}

async fn execute(
    app: &App,
    user: i64,
    server: i64,
    headers: &HeaderMap,
    metadata: &history::Metadata,
    sql: &str,
) -> Result<Reply, Reply> {
    // Reload the owner's active profile on each request, including its current read-only flag.
    let profile = connections::profile(app, user, server).await?;
    let result = if profile.dbtype == "sqlite" {
        sqlite::query(Path::new(&profile.dbname), sql, profile.read_only).await
    } else {
        let tab = app.editors.get(
            headers,
            server,
            metadata.connection_id.as_deref(),
            metadata.dbname.as_deref(),
        )?;
        let mut socket = tab.socket.lock().await;
        // Taking the socket means a cancelled future cannot put a half-executed command back.
        let (mut db, read_only) = socket.take().ok_or_else(disconnected)?;
        if read_only != profile.read_only {
            db = network::open(&profile, &tab.database)
                .await
                .map_err(|msg| error(503, &msg))?;
        }
        let result = network::query_on(&mut db, sql, profile.read_only, 100).await;
        if let Err(message) = &result
            && network::is_connection_error(message)
        {
            return Err(error(503, message));
        }
        *socket = Some((db, profile.read_only));
        result
    }
    .map_err(|msg| {
        let status = if profile.read_only && msg.contains("read-only") {
            403
        } else {
            400
        };
        let mut reply = error(status, &msg);
        reply.0["data"] =
            json!({"sql":sql,"message":msg,"error":true,"rows":[],"columns":[],"fields":[]});
        reply
    })?;
    let message = result["message"].as_str().unwrap_or("Ok").to_owned();
    Ok(ok(result, &message))
}
