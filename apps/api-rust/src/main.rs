mod activity;
mod ai;
mod auth;
mod chats;
mod config;
mod connections;
#[cfg(feature = "desktop")]
mod desktop;
mod editor;
mod export;
mod grid;
mod history;
mod import;
mod network;
mod network_grid;
mod query;
mod service;
mod sessions;
mod sqlite;
mod tree;
mod update;
#[cfg(feature = "web")]
mod web;

use axum::{
    Json, Router,
    http::{Method, header},
    routing::{get, post},
};
use clap::{CommandFactory, FromArgMatches};
use config::{Args, Config};
use serde_json::{Value, json};
use sqlx::{SqlitePool, sqlite::SqliteConnectOptions};
use std::sync::Arc;
use tokio::net::TcpListener;
use tower_http::cors::CorsLayer;

#[derive(Clone)]
struct App {
    db: SqlitePool,
    config: Config,
    registration_limit: i64,
    editors: editor::Editors,
    password_slots: Arc<tokio::sync::Semaphore>,
}

type Reply = Json<Value>;

fn error(status: u16, message: &str) -> Reply {
    Json(json!({"success": false, "status": status, "message": message, "data": null}))
}

fn ok(data: Value, message: &str) -> Reply {
    Json(json!({"success": true, "status": 200, "message": message, "data": data}))
}

async fn router(options: SqliteConnectOptions, config: Config) -> Result<Router, sqlx::Error> {
    let db = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options.foreign_keys(true))
        .await?;
    sqlx::raw_sql(include_str!("schema.sql"))
        .execute(&db)
        .await?;
    sqlx::raw_sql(include_str!("sessions.sql"))
        .execute(&db)
        .await?;
    sqlx::raw_sql(include_str!("history.sql"))
        .execute(&db)
        .await?;
    sqlx::raw_sql(include_str!("chats.sql"))
        .execute(&db)
        .await?;
    if let Some(source) = &config.import_source
        && let Err(err) = import::attempt(&db, source).await
    {
        eprintln!(
            "JS import skipped ({}): {err}. Continuing with Rust data.",
            source.display()
        );
    }
    connections::upgrade(&db).await?;
    import::chats(&db).await;
    // Imported accounts count toward the limit. The flag grants one signup per run.
    let registration_limit = if config.allow_registration {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) + 1 FROM users")
            .fetch_one(&db)
            .await?
    } else {
        1
    };
    let state = App {
        db,
        config,
        registration_limit,
        editors: editor::Editors::new(),
        password_slots: Arc::new(tokio::sync::Semaphore::new(2)),
    };
    let cors = if cfg!(feature = "desktop") {
        CorsLayer::new()
    } else {
        CorsLayer::new()
            .allow_origin([
                "http://localhost:5173".parse().unwrap(),
                "http://127.0.0.1:5173".parse().unwrap(),
            ])
            .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PATCH,
                Method::PUT,
                Method::DELETE,
            ])
    };

    let tools = connections::routes()
        .merge(sessions::routes())
        .merge(chats::routes())
        .route("/generate/chat", post(ai::chat))
        .route("/tree", post(tree::tree))
        .route("/connections/{id}/activity", get(activity::show))
        .route("/connect", post(query::connect))
        .route("/query", post(query::query))
        .route("/query/history", get(history::list))
        .route("/patch", post(grid::patch))
        .route("/export", post(export::prepare))
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            auth::require_user,
        ));
    let api = Router::new()
        .nest("/api/v1/tools", tools)
        .route("/api/v1/open/tools/export", get(export::download))
        .layer(axum::Extension(export::Downloads::default()))
        .route("/api/v1/auth/logout", post(auth::logout))
        .route("/api/v1/auth/config", get(auth::config))
        .route("/api/v1/update", get(update::notice))
        .route("/api/v1/auth/signup", post(auth::signup))
        .route("/api/v1/auth/login", post(auth::login))
        .route("/api/v1/auth/account", get(auth::account))
        .layer(cors)
        .with_state(state);
    #[cfg(feature = "web")]
    let api = api.fallback(web::serve);
    #[cfg(not(feature = "web"))]
    let api = api.fallback(async || error(404, "Route not found"));
    Ok(api)
}

fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let matches = Args::command().get_matches();
    if let Some(action) = matches.get_one::<clap::Id>("service") {
        return Ok(service::manage(action.as_str())?);
    }
    let args = Args::from_arg_matches(&matches)?;
    if args.update {
        return tokio::runtime::Runtime::new()?.block_on(update::run());
    }
    #[cfg(windows)]
    if args.windows_service {
        return Ok(service::windows::dispatch()?);
    }
    if args.database.is_none() {
        service::cleanup();
    }
    #[cfg(feature = "desktop")]
    if !args.server {
        return desktop::run(args);
    }
    tokio::runtime::Runtime::new()?.block_on(async {
        let listener = bind(args.port).await?;
        let app = initialize(args).await?;
        serve(listener, app).await
    })?;
    Ok(())
}

#[cfg(windows)]
fn run_service(args: Args, shutdown: tokio::sync::oneshot::Receiver<()>) -> std::io::Result<()> {
    tokio::runtime::Runtime::new()?.block_on(async {
        let listener = bind(args.port).await?;
        let app = initialize(args).await.map_err(std::io::Error::other)?;
        service::windows::ready()?;
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = shutdown.await;
            })
            .await
    })
}

async fn bind(port: u16) -> std::io::Result<TcpListener> {
    TcpListener::bind(("127.0.0.1", port)).await.map_err(|err| {
        if err.kind() == std::io::ErrorKind::AddrInUse {
            std::io::Error::new(err.kind(), format!("Port {port} is busy. Stop the previous Thoughts server or choose another port with --port."))
        } else {
            err
        }
    })
}

async fn initialize(args: Args) -> Result<Router, Box<dyn std::error::Error + Send + Sync>> {
    let managed = args.managed_server;
    #[cfg(windows)]
    let managed = managed || args.windows_service;
    let mut config_path = args.config;
    let database = match args.database {
        Some(path) => path,
        None if cfg!(feature = "desktop") || managed => {
            let dir = import::installed_directory().ok_or_else(|| {
                std::io::Error::other("Cannot locate the Thoughts data directory")
            })?;
            std::fs::create_dir_all(&dir)?;
            config_path = config_path.or_else(|| {
                ["config.yaml", "config.yml"]
                    .into_iter()
                    .map(|name| dir.join(name))
                    .find(|path| path.is_file())
            });
            dir.join("thoughts-rust.db")
        }
        None => {
            config_path = config_path.or_else(|| {
                ["config.yaml", "config.yml"]
                    .into_iter()
                    .map(std::path::PathBuf::from)
                    .find(|path| path.is_file())
            });
            "thoughts-rust.db".into()
        }
    };
    let mut config = Config::load(config_path)?;
    config.allow_registration = args.allow_registration;
    import::configure(&mut config, &database, args.import_js, args.no_import)?;
    // A JS import can contain saved credentials. Create new account databases privately.
    #[cfg(unix)]
    if !database.exists() {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&database)?;
    }
    let options = SqliteConnectOptions::new()
        .filename(&database)
        .create_if_missing(true);
    let app = router(options, config)
        .await?
        .layer(axum::Extension(update::Checks::start()));
    if managed {
        return Ok(service::identify(app, Some(&database))?);
    }
    Ok(app)
}

async fn serve(
    listener: TcpListener,
    app: Router,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    println!(
        "Thoughts API listening on http://{}",
        listener.local_addr()?
    );
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            #[cfg(unix)]
            if let Ok(mut terminate) =
                tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            {
                tokio::select! {
                    _ = terminate.recv() => {},
                    _ = tokio::signal::ctrl_c() => {},
                }
                return;
            }
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod import_tests;
