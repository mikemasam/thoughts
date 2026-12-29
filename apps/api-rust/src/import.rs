// Read the previous installation only on first use. Keep a copy of application
// rows that don't yet have a Rust equivalent, without running JS schema code.
use crate::config::Config;
use sqlx::{Connection, SqliteConnection, SqlitePool};
use std::{
    io,
    path::{Path, PathBuf},
};

pub fn installed_directory() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        PathBuf::from(std::env::var_os("APPDATA")?)
    } else if cfg!(target_os = "macos") {
        std::env::home_dir()?.join("Library/Preferences")
    } else {
        std::env::home_dir()?.join(".config")
    };
    Some(base.join("thoughts"))
}

fn discover(target: &Path) -> Option<PathBuf> {
    let installed = installed_directory();
    // Installed launches must never import a project found in the working directory.
    if let Some(dir) = &installed
        && target.parent() == Some(dir.as_path())
    {
        let source = dir.join("thoughts.db");
        return source.is_file().then_some(source);
    }
    let cwd = std::env::current_dir().ok()?;
    let mut paths = Vec::new();
    if cwd.ends_with("apps/api-rust") {
        paths.push(cwd.join("../../thoughts.db"));
    }
    if cwd.join("apps/api-js").is_dir() {
        paths.push(cwd.join("thoughts.db"));
    }
    if let Some(dir) = installed {
        paths.push(dir.join("thoughts.db"));
    }
    paths.push(target.with_file_name("thoughts.db"));
    paths.into_iter().find(|p| p.is_file())
}

pub fn configure(
    config: &mut Config,
    target: &Path,
    explicit: Option<PathBuf>,
    skip: bool,
) -> io::Result<()> {
    if target
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case(std::ffi::OsStr::new("thoughts.db")))
    {
        return Err(io::Error::other(
            "Use a separate Rust database. Use --import-js to read thoughts.db.",
        ));
    }
    if skip {
        return Ok(());
    }
    let source = explicit.or_else(|| discover(target));
    if let Some(ref path) = source
        && let (Ok(src), Ok(dst)) = (path.canonicalize(), target.canonicalize())
        && src == dst
    {
        return Err(io::Error::other(
            "JS and Rust database paths must be different",
        ));
    }
    config.import_source = source;
    Ok(())
}

pub async fn attempt(pool: &SqlitePool, source: &Path) -> sqlx::Result<()> {
    let mut conn = pool.acquire().await?;
    if !empty(&mut conn).await? {
        return Ok(());
    }
    let mut uri = url::Url::from_file_path(source.canonicalize()?)
        .map_err(|_| io::Error::other("Invalid JS database path"))?;
    uri.set_query(Some("mode=ro"));
    sqlx::query("ATTACH DATABASE ? AS legacy")
        .bind(uri.as_str())
        .execute(&mut *conn)
        .await?;
    let result = copy(&mut conn).await;
    // Do not return a connection with the original database still attached.
    if let Err(err) = sqlx::query("DETACH DATABASE legacy")
        .execute(&mut *conn)
        .await
    {
        conn.close_on_drop();
        result?;
        return Err(err);
    }
    result
}

async fn empty(conn: &mut SqliteConnection) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT NOT EXISTS(SELECT 1 FROM main.users)
        AND NOT EXISTS(SELECT 1 FROM main.server_connections)
        AND NOT EXISTS(SELECT 1 FROM main.sqlite_schema WHERE name='js_import')",
    )
    .fetch_one(conn)
    .await
}

fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "\"\""))
}

const TIMESTAMPS: &[(&str, &str)] = &[
    ("created_at", "TEXT"),
    ("updated_at", "TEXT"),
    ("deleted_at", "TEXT"),
];

async fn copy(conn: &mut SqliteConnection) -> sqlx::Result<()> {
    let mut tx = conn.begin().await?;
    let db = &mut *tx;
    if !empty(db).await? {
        return Ok(());
    }
    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM legacy.sqlite_schema WHERE type='table'
         AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'knex_*'
         AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY name",
    )
    .fetch_all(&mut *db)
    .await?;
    let has = |name: &str| tables.iter().any(|s| s == name);
    if !has("users") || !has("server_connections") {
        return Err(io::Error::other("Not a Thoughts JavaScript database").into());
    }
    // Preserve JS data and IDs verbatim, including shared network connections,
    // encrypted user keys, archived tabs, chat messages and optional future fields.
    for table in &tables {
        let sql = format!(
            "CREATE TABLE main.{} AS SELECT * FROM legacy.{}",
            quote(&format!("js_data_{table}")),
            quote(table)
        );
        sqlx::query(&sql).execute(&mut *db).await?;
    }
    add_missing(db, "js_data_users", TIMESTAMPS).await?;
    let users = sqlx::query(
        "INSERT INTO main.users(id,name,email,password_hash,created_at,updated_at,deleted_at)
        SELECT id,coalesce(name,email),trim(email),'js-hmac-sha256:' || password_hash,
               coalesce(created_at,CURRENT_TIMESTAMP),coalesce(updated_at,CURRENT_TIMESTAMP),deleted_at
        FROM main.js_data_users",
    )
    .execute(&mut *db)
    .await?
    .rows_affected();
    add_missing(
        db,
        "js_data_server_connections",
        &[
            ("user_id", "INTEGER"),
            ("dbname", "TEXT"),
            ("status", "TEXT DEFAULT 'ACTIVE'"),
            ("access_control", "INTEGER DEFAULT 0"),
            ("deleted_at", "TEXT"),
            ("port", "INTEGER"),
            ("password", "TEXT"),
        ],
    )
    .await?;
    sqlx::raw_sql(include_str!("import_connection_map.sql"))
        .execute(&mut *db)
        .await?;
    sqlx::raw_sql(include_str!("import_connections.sql"))
        .execute(&mut *db)
        .await?;
    if has("session_tabs") {
        add_missing(db, "js_data_session_tabs", TIMESTAMPS).await?;
        add_missing(
            db,
            "js_data_session_tabs",
            &[
                ("status", "TEXT DEFAULT 'ACTIVE'"),
                ("sql", "TEXT"),
                ("dbname", "TEXT"),
                ("label", "TEXT"),
            ],
        )
        .await?;
        sqlx::raw_sql(include_str!("import_tab_map.sql"))
            .execute(&mut *db)
            .await?;
        sqlx::raw_sql(include_str!("import_tabs.sql"))
            .execute(&mut *db)
            .await?;
    } else {
        sqlx::query("CREATE TEMP TABLE tab_map(original_id,owner,new_id)")
            .execute(&mut *db)
            .await?;
    }
    if has("query_history") {
        add_missing(db, "js_data_query_history", TIMESTAMPS).await?;
        // Preserve rows from older history formats even if they can't be displayed yet.
        if let Err(err) = sqlx::query(include_str!("import_history.sql"))
            .execute(&mut *db)
            .await
        {
            eprintln!("Kept query history in the JS snapshot only: {err}");
        }
    }
    sqlx::raw_sql("DROP TABLE temp.tab_map; DROP TABLE temp.connection_map;")
        .execute(&mut *db)
        .await?;
    sqlx::raw_sql(
        "CREATE TABLE main.js_import(imported_at TEXT DEFAULT CURRENT_TIMESTAMP);
        INSERT INTO main.js_import DEFAULT VALUES;",
    )
    .execute(&mut *db)
    .await?;
    tx.commit().await?;
    eprintln!(
        "Imported {users} accounts and preserved {} JavaScript tables.",
        tables.len()
    );
    Ok(())
}

// Older releases preserved chats in snapshots without populating the live tables.
pub async fn chats(pool: &SqlitePool) {
    if let Err(err) = copy_chats(pool).await {
        eprintln!("Kept chats in the JS snapshot only: {err}");
    }
}

async fn copy_chats(pool: &SqlitePool) -> sqlx::Result<()> {
    let mut tx = pool.begin().await?;
    let db = &mut *tx;
    let ready: bool = sqlx::query_scalar(
        "SELECT COUNT(*) = 3 AND NOT EXISTS (
             SELECT 1 FROM pragma_table_info('js_import') WHERE name = 'chats_imported_at'
         ) FROM sqlite_schema WHERE type='table'
           AND name IN ('js_import','js_data_chats','js_data_session_tabs')",
    )
    .fetch_one(&mut *db)
    .await?;
    if !ready {
        return Ok(());
    }
    add_missing(db, "js_data_chats", TIMESTAMPS).await?;
    add_missing(
        db,
        "js_data_chats",
        &[("title", "TEXT"), ("status", "TEXT")],
    )
    .await?;
    sqlx::raw_sql(include_str!("import_connection_map.sql"))
        .execute(&mut *db)
        .await?;
    sqlx::raw_sql(include_str!("import_tab_map.sql"))
        .execute(&mut *db)
        .await?;
    sqlx::raw_sql(include_str!("import_chats.sql"))
        .execute(&mut *db)
        .await?;
    if sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='js_data_chat_messages')",
    )
    .fetch_one(&mut *db)
    .await?
    {
        add_missing(db, "js_data_chat_messages", TIMESTAMPS).await?;
        sqlx::raw_sql(include_str!("import_chat_messages.sql"))
            .execute(&mut *db)
            .await?;
    }
    sqlx::raw_sql(
        "DROP TABLE temp.tab_map;
         DROP TABLE temp.connection_map;
         ALTER TABLE js_import ADD COLUMN chats_imported_at TEXT;
         UPDATE js_import SET chats_imported_at = CURRENT_TIMESTAMP;",
    )
    .execute(&mut *db)
    .await?;
    tx.commit().await
}

// Only the imported copies receive compatibility columns for older JS schemas.
async fn add_missing(
    db: &mut SqliteConnection,
    table: &str,
    defaults: &[(&str, &str)],
) -> sqlx::Result<()> {
    let columns: Vec<String> = sqlx::query_scalar("SELECT name FROM pragma_table_info(?)")
        .bind(table)
        .fetch_all(&mut *db)
        .await?;
    for &(name, definition) in defaults {
        if !columns.iter().any(|col| col == name) {
            sqlx::query(&format!(
                "ALTER TABLE main.{table} ADD COLUMN {name} {definition}"
            ))
            .execute(&mut *db)
            .await?;
        }
    }
    Ok(())
}
