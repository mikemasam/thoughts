// The browser opens the download in a new tab, without an Authorization header.
// A single-use key binds that request to the issuing session and database.
use crate::{App, Reply, auth, connections, error, network, ok, sqlite};
use axum::{
    Extension, Json,
    extract::{Query, State, rejection::JsonRejection},
    http::{HeaderMap, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Deserialize)]
pub struct Export {
    server_connection_id: i64,
    connection_id: Option<String>,
    dbname: Option<String>,
    sql: String,
}

// Bind a ticket to the saved destination without caching database passwords.
#[derive(PartialEq)]
struct Destination {
    driver: String,
    database: String,
    host: String,
    port: u16,
    username: String,
}

impl From<&connections::Profile> for Destination {
    fn from(profile: &connections::Profile) -> Self {
        Self {
            driver: profile.dbtype.clone(),
            database: profile.dbname.clone(),
            host: profile.hostname.clone(),
            port: profile.port,
            username: profile.username.clone(),
        }
    }
}

struct Ticket {
    request: Export,
    user: i64,
    session: Vec<u8>,
    destination: Destination,
    issued: Instant,
}

const TTL: Duration = Duration::from_secs(300);

#[derive(Default, Clone)]
pub struct Downloads(Arc<Mutex<HashMap<String, Ticket>>>);

pub async fn prepare(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Extension(downloads): Extension<Downloads>,
    headers: HeaderMap,
    body: Result<Json<Export>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(mut request) = body.map_err(|_| error(400, "Invalid export request"))?;
    if request.sql.trim().is_empty() {
        return Err(error(400, "Missing SQL"));
    }
    let profile = connections::profile(&app, user, request.server_connection_id).await?;
    if profile.dbtype != "sqlite" {
        network::validate(&request.sql, true).map_err(|message| error(400, &message))?;
    }
    if profile.dbtype != "sqlite" && request.connection_id.is_some() {
        let tab = app.editors.get(
            &headers,
            request.server_connection_id,
            request.connection_id.as_deref(),
            request.dbname.as_deref(),
        )?;
        request.dbname = Some(tab.database.clone());
    }
    let session = auth::token_hash(&headers).map_err(|_| error(401, "Login required"))?;
    let ticket = Ticket {
        request,
        user,
        session,
        destination: Destination::from(&profile),
        issued: Instant::now(),
    };
    let mut pending = downloads.0.lock().unwrap();
    pending.retain(|_, entry| entry.issued.elapsed() < TTL);
    if pending.len() >= 64 {
        return Err(error(429, "Too many pending downloads"));
    }
    let key = hex::encode(rand::random::<[u8; 32]>());
    pending.insert(key.clone(), ticket);
    Ok(ok(json!({"key":key}), "Ok"))
}

#[derive(Deserialize)]
pub struct Download {
    key: String,
}

pub async fn download(
    State(app): State<App>,
    Extension(downloads): Extension<Downloads>,
    Query(input): Query<Download>,
) -> Result<Response, Reply> {
    let expired = || error(404, "Download expired or unavailable");
    let ticket = downloads
        .0
        .lock()
        .unwrap()
        .remove(&input.key)
        .filter(|t| t.issued.elapsed() < TTL)
        .ok_or_else(expired)?;
    sqlx::query(
        "SELECT 1 FROM auth_sessions s JOIN users u ON u.id=s.user_id
                 WHERE s.token_hash=? AND s.user_id=? AND u.deleted_at IS NULL",
    )
    .bind(ticket.session)
    .bind(ticket.user)
    .fetch_optional(&app.db)
    .await
    .map_err(|_| error(500, "Session lookup failed"))?
    .ok_or_else(expired)?;
    let profile =
        connections::profile(&app, ticket.user, ticket.request.server_connection_id).await?;
    if Destination::from(&profile) != ticket.destination {
        return Err(expired());
    }
    let database = profile.database_name(ticket.request.dbname.as_deref());
    let stream = if profile.dbtype == "sqlite" {
        sqlite::export(Path::new(database), &ticket.request.sql).await
    } else {
        network::export(&profile, database, &ticket.request.sql).await
    }
    .map_err(|msg| error(400, &msg))?;
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=download.csv",
            ),
            (header::CACHE_CONTROL, "no-store"),
        ],
        stream,
    )
        .into_response())
}
