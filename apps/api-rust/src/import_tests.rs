use crate::{App, auth, config::Config, import};
use axum::{Json, extract::State};
use hmac::{Hmac, Mac};
use serde_json::json;
use sha2::Sha256;
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
};
use std::path::PathBuf;

const PASSWORD: &str = "example password";
const EMAIL: &str = "alex@example.org";

fn js_hash() -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(b"secret").unwrap();
    mac.update(PASSWORD.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

struct Source(PathBuf);

impl Drop for Source {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

async fn source(extra: &str) -> sqlx::Result<Source> {
    let path = std::env::temp_dir().join(format!("thoughts-import-{}.db", rand::random::<u128>()));
    std::fs::File::create_new(&path)?;
    let source = Source(path);
    let db = SqlitePool::connect_with(SqliteConnectOptions::new().filename(&source.0)).await?;
    sqlx::raw_sql(
        "CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,email TEXT,password_hash TEXT,umk TEXT);
         CREATE TABLE server_connections(id INTEGER PRIMARY KEY,name TEXT,dbtype TEXT,dbname TEXT,user_id INTEGER,status TEXT,access_control INTEGER);
         INSERT INTO server_connections VALUES(17,'Local','sqlite','sample.db',7,'ACTIVE',1);",
    ).execute(&db).await?;
    sqlx::query("INSERT INTO users VALUES(7,'Alex',?,?,'unused')")
        .bind(EMAIL)
        .bind(js_hash())
        .execute(&db)
        .await?;
    if !extra.is_empty() {
        sqlx::raw_sql(extra).execute(&db).await?;
    }
    db.close().await;
    Ok(source)
}

async fn target() -> sqlx::Result<SqlitePool> {
    let db = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .in_memory(true)
                .foreign_keys(true),
        )
        .await?;
    for schema in [
        include_str!("schema.sql"),
        include_str!("sessions.sql"),
        include_str!("history.sql"),
        include_str!("chats.sql"),
    ] {
        sqlx::raw_sql(schema).execute(&db).await?;
    }
    Ok(db)
}

#[tokio::test]
async fn import_preserves_ownership_tabs_and_history_once() -> sqlx::Result<()> {
    let source = source(
        "CREATE TABLE session_tabs(id INTEGER PRIMARY KEY,label TEXT,server_connection_id TEXT,dbname TEXT,sql TEXT,status TEXT,created_at TEXT,updated_at TEXT);
         INSERT INTO session_tabs VALUES(23,'Example','17','sample.db','SELECT 2','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
         CREATE TABLE query_history(id INTEGER PRIMARY KEY,user_id INTEGER,tab_id TEXT,sql TEXT,server_connection_id INTEGER,connection_id TEXT,dbname TEXT,submitted_at_ms INTEGER,status TEXT,error_message TEXT);
         INSERT INTO query_history VALUES(33,7,'23','SELECT 2',17,'runtime','sample.db',123456,'success',NULL);",
    ).await?;
    let db = target().await?;
    import::attempt(&db, &source.0).await?;
    import::attempt(&db, &source.0).await?;
    let rows: Vec<(i64, String, String, String, i64)> = sqlx::query_as(
        "SELECT u.id, c.dbname, s.label, h.sql, h.submitted_at_ms FROM users u
         JOIN server_connections c ON c.user_id=u.id
         JOIN session_tabs s ON s.user_id=u.id AND s.server_connection_id=c.id
         JOIN query_history h ON h.user_id=u.id AND h.server_connection_id=c.id AND h.tab_id=CAST(s.id AS TEXT)",
    ).fetch_all(&db).await?;
    assert_eq!(
        rows,
        vec![(
            7,
            "sample.db".into(),
            "Example".into(),
            "SELECT 2".into(),
            123456
        )]
    );
    Ok(())
}

#[tokio::test]
async fn import_does_not_reactivate_deleted_records() -> sqlx::Result<()> {
    let source = source(
        "ALTER TABLE users ADD COLUMN deleted_at TEXT;
         UPDATE users SET deleted_at='2025-01-01';
         ALTER TABLE server_connections ADD COLUMN deleted_at TEXT;
         UPDATE server_connections SET deleted_at='2025-01-02';
         CREATE TABLE session_tabs(id INTEGER PRIMARY KEY,server_connection_id TEXT,deleted_at TEXT);
         INSERT INTO session_tabs VALUES(23,'17','2025-01-03');
         CREATE TABLE query_history(id INTEGER PRIMARY KEY,user_id INTEGER,tab_id TEXT,sql TEXT,server_connection_id INTEGER,connection_id TEXT,dbname TEXT,submitted_at_ms INTEGER,status TEXT,error_message TEXT,deleted_at TEXT);
         INSERT INTO query_history VALUES(33,7,'23','SELECT 2',17,'runtime','sample.db',123456,'success',NULL,'2025-01-04');",
    ).await?;
    let db = target().await?;
    import::attempt(&db, &source.0).await?;
    let row: (String, String, String, String) = sqlx::query_as(
        "SELECT u.deleted_at,c.status,s.deleted_at,h.deleted_at FROM users u
         JOIN server_connections c ON c.user_id=u.id
         JOIN session_tabs s ON s.server_connection_id=c.id
         JOIN query_history h ON h.server_connection_id=c.id",
    )
    .fetch_one(&db)
    .await?;
    assert_eq!(
        row,
        (
            "2025-01-01".into(),
            "ARCHIVED".into(),
            "2025-01-03".into(),
            "2025-01-04".into()
        )
    );
    Ok(())
}

#[tokio::test]
async fn duplicate_source_emails_roll_back_the_import() -> sqlx::Result<()> {
    let source =
        source("INSERT INTO users SELECT 8,'Other',email,password_hash,umk FROM users WHERE id=7;")
            .await?;
    let db = target().await?;
    assert!(import::attempt(&db, &source.0).await.is_err());
    let counts: (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM users), (SELECT COUNT(*) FROM server_connections)",
    )
    .fetch_one(&db)
    .await?;
    assert_eq!(counts, (0, 0));
    Ok(())
}

#[tokio::test]
async fn nonempty_target_is_untouched() -> sqlx::Result<()> {
    let source = source("").await?;
    let db = target().await?;
    sqlx::query("INSERT INTO users(id,name,email,password_hash) VALUES(1,'Existing','existing@example.org','unchanged')").execute(&db).await?;
    import::attempt(&db, &source.0).await?;
    let rows: Vec<(i64, String)> = sqlx::query_as("SELECT id,password_hash FROM users")
        .fetch_all(&db)
        .await?;
    assert_eq!(rows, vec![(1, "unchanged".into())]);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM server_connections")
            .fetch_one(&db)
            .await?,
        0
    );
    Ok(())
}

#[tokio::test]
async fn legacy_login_upgrades_only_after_correct_password() -> sqlx::Result<()> {
    let source = source("").await?;
    let db = target().await?;
    import::attempt(&db, &source.0).await?;
    let state = App {
        db: db.clone(),
        config: Config::default(),
        registration_limit: 1,
        editors: Default::default(),
        password_slots: std::sync::Arc::new(tokio::sync::Semaphore::new(1)),
    };
    let login = |password: &str| {
        let credentials =
            serde_json::from_value(json!({"email": EMAIL, "password":password})).unwrap();
        auth::login(State(state.clone()), Ok(Json(credentials)))
    };
    let hash = || {
        sqlx::query_scalar::<_, String>("SELECT password_hash FROM users WHERE email=?")
            .bind(EMAIL)
            .fetch_one(&db)
    };
    let original = format!("js-hmac-sha256:{}", js_hash());
    assert_eq!(hash().await?, original);
    assert!(login("incorrect").await.is_err());
    assert_eq!(hash().await?, original);
    for _ in 0..2 {
        let Ok(Json(response)) = login(PASSWORD).await else {
            panic!("The imported account should accept its original password");
        };
        assert_eq!(response["success"], true);
        assert!(response["data"]["token"].is_string());
        assert!(hash().await?.starts_with("$argon2id$"));
    }
    Ok(())
}

#[tokio::test]
async fn older_shared_connections_get_per_user_tabs_and_private_history() -> sqlx::Result<()> {
    let source = source(
        "INSERT INTO users SELECT 8,'Sam','sam@example.org',password_hash,'other-key' FROM users WHERE id=7;
         DROP TABLE server_connections;
         CREATE TABLE server_connections(id INTEGER PRIMARY KEY,dbtype TEXT,name TEXT,hostname TEXT,port TEXT,dbname TEXT,username TEXT,password TEXT);
         INSERT INTO server_connections VALUES
            (17,'postgres','Reports','pg.example.org','5432','reports','reader','encrypted-pg'),
            (18,'mysql','Sales','mysql.example.org','3306','sales','reader','encrypted-mysql');
         CREATE TABLE session_tabs(id INTEGER PRIMARY KEY,label TEXT,server_connection_id TEXT,dbname TEXT,sql TEXT);
         INSERT INTO session_tabs VALUES (23,'Overview','17','reports','SELECT 1'),(24,'Orders','18','sales','SELECT 2');
         CREATE TABLE query_history(id INTEGER PRIMARY KEY,user_id INTEGER,tab_id TEXT,sql TEXT,server_connection_id INTEGER,connection_id TEXT,dbname TEXT,submitted_at_ms INTEGER,status TEXT,error_message TEXT);
         INSERT INTO query_history VALUES
            (33,7,'23','SELECT 7',17,'first','reports',123456,'success',NULL),
            (34,8,'23','SELECT 8',17,'second','reports',123457,'success',NULL),
            (35,8,'24','SELECT 9',18,'third','sales',123458,'success',NULL);",
    ).await?;
    let before = std::fs::read(&source.0)?;
    let db = target().await?;
    import::attempt(&db, &source.0).await?;
    assert_eq!(std::fs::read(&source.0)?, before);

    crate::connections::upgrade(&db).await?;
    let restored: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM network_connections n JOIN server_connections c
         ON c.id=n.server_connection_id
         WHERE n.username='reader' AND (
            (c.dbtype='postgres' AND n.port=5432 AND n.hostname='pg.example.org' AND n.password='encrypted-pg')
         OR (c.dbtype='mysql' AND n.port=3306 AND n.hostname='mysql.example.org' AND n.password='encrypted-mysql'))",
    ).fetch_one(&db).await?;
    assert_eq!(restored, 4);
    let copies: Vec<(i64, i64, i64, String, String)> = sqlx::query_as(
        "SELECT c.user_id,c.id,t.id,c.dbtype,t.label
         FROM server_connections c JOIN session_tabs t ON t.server_connection_id=c.id AND t.user_id=c.user_id
         WHERE c.status='ACTIVE' AND c.access_control=0 AND t.status='ACTIVE'
         ORDER BY c.user_id,t.label",
    ).fetch_all(&db).await?;
    assert_eq!(copies.len(), 4);
    assert_eq!(copies[0], (7, 18, 24, "mysql".into(), "Orders".into()));
    assert_eq!(copies[1], (7, 17, 23, "postgres".into(), "Overview".into()));
    for (owner, connection, tab, kind, label) in &copies[2..] {
        assert_eq!(*owner, 8);
        assert!(*connection > 18 && *tab > 24);
        assert!(matches!(
            (kind.as_str(), label.as_str()),
            ("mysql", "Orders") | ("postgres", "Overview")
        ));
    }
    let history: Vec<(i64,i64,i64,String,String)> = sqlx::query_as(
        "SELECT h.id,h.user_id,t.user_id,c.dbtype,h.sql
         FROM query_history h
         LEFT JOIN session_tabs t ON h.tab_id=CAST(t.id AS TEXT) AND t.server_connection_id=h.server_connection_id
         LEFT JOIN server_connections c ON h.server_connection_id=c.id AND h.user_id=c.user_id
         ORDER BY h.id",
    ).fetch_all(&db).await?;
    assert_eq!(
        history,
        vec![
            (33, 7, 7, "postgres".into(), "SELECT 7".into()),
            (34, 8, 8, "postgres".into(), "SELECT 8".into()),
            (35, 8, 8, "mysql".into(), "SELECT 9".into())
        ]
    );
    let original: Vec<(i64, String, String)> =
        sqlx::query_as("SELECT id,hostname,password FROM js_data_server_connections ORDER BY id")
            .fetch_all(&db)
            .await?;
    assert_eq!(
        original,
        vec![
            (17, "pg.example.org".into(), "encrypted-pg".into()),
            (18, "mysql.example.org".into(), "encrypted-mysql".into())
        ]
    );
    Ok(())
}

#[tokio::test]
async fn preserves_original_chat_and_message_data() -> sqlx::Result<()> {
    let source = source(
        r#"CREATE TABLE chats(id TEXT PRIMARY KEY,user_id INTEGER,session_id INTEGER,title TEXT,status TEXT);
           CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,chat_id TEXT,message_id TEXT,role TEXT,parts_json TEXT);
           INSERT INTO chats VALUES('chat-a',7,23,'Recent orders','ACTIVE');
           INSERT INTO chat_messages VALUES(89,'chat-a','msg-a','user','[{"type":"text","text":"Orders?"}]');"#,
    ).await?;
    let before = std::fs::read(&source.0)?;
    let db = target().await?;
    import::attempt(&db, &source.0).await?;
    assert_eq!(std::fs::read(&source.0)?, before);
    let rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT c.session_id,c.title,m.parts_json FROM js_data_chats c
         JOIN js_data_chat_messages m ON m.chat_id=c.id
         WHERE c.id='chat-a' AND c.user_id=7 AND m.id=89 AND m.message_id='msg-a' AND m.role='user'",
    ).fetch_all(&db).await?;
    assert_eq!(
        rows,
        vec![(
            23,
            "Recent orders".into(),
            r#"[{"type":"text","text":"Orders?"}]"#.into()
        )]
    );
    Ok(())
}

#[tokio::test]
async fn restores_snapshotted_chats_to_their_owners_copied_tabs_once() -> sqlx::Result<()> {
    let source = source(
        r#"INSERT INTO users SELECT 8,'Sam','sam@example.org',password_hash,'key' FROM users WHERE id=7;
           UPDATE server_connections SET dbtype='postgres',user_id=NULL WHERE id=17;
           CREATE TABLE session_tabs(id INTEGER PRIMARY KEY,server_connection_id TEXT);
           INSERT INTO session_tabs VALUES(22,'17'),(23,'17');
           CREATE TABLE chats(id TEXT PRIMARY KEY,user_id INTEGER,session_id INTEGER,title TEXT,deleted_at TEXT);
           INSERT INTO chats VALUES ('chat-a',8,23,'Orders',NULL),
                                    ('chat-b',7,23,'Old','2026-04-01'),
                                    ('orphan',7,99,'No tab',NULL);
           CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,chat_id TEXT,message_id TEXT,role TEXT,parts_json TEXT,deleted_at TEXT);
           INSERT INTO chat_messages VALUES (89,'chat-a','msg-a','user','[{"type":"text","text":"Orders?"}]',NULL),
                                            (90,'chat-a','msg-b','assistant','[]','2026-04-02'),
                                            (91,'orphan','msg-c','user','[]',NULL);"#,
    ).await?;
    let db = target().await?;
    import::attempt(&db, &source.0).await?;
    drop(source);
    // Simulate an older Rust installation with a new account added since the JS import.
    sqlx::query(
        "INSERT INTO users(name,email,password_hash) VALUES('Local','new@example.org','unused')",
    )
    .execute(&db)
    .await?;
    import::chats(&db).await;
    let owner: (i64, i64, i64) = sqlx::query_as(
        "SELECT c.user_id, t.user_id, t.id FROM chats c JOIN session_tabs t ON t.id=c.session_id
         WHERE c.id='chat-a'",
    )
    .fetch_one(&db)
    .await?;
    assert_eq!(owner, (8, 8, 27));
    sqlx::query("UPDATE chats SET title='Renamed' WHERE id='chat-a'")
        .execute(&db)
        .await?;
    import::chats(&db).await;
    let chats: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT title,deleted_at FROM chats ORDER BY id")
            .fetch_all(&db)
            .await?;
    assert_eq!(
        chats,
        vec![
            ("Renamed".into(), None),
            ("Old".into(), Some("2026-04-01".into()))
        ]
    );
    let messages: Vec<(i64, String, String, Option<String>)> =
        sqlx::query_as("SELECT id,message_id,parts_json,deleted_at FROM chat_messages ORDER BY id")
            .fetch_all(&db)
            .await?;
    assert_eq!(
        messages,
        vec![
            (
                89,
                "msg-a".into(),
                r#"[{"type":"text","text":"Orders?"}]"#.into(),
                None
            ),
            (90, "msg-b".into(), "[]".into(), Some("2026-04-02".into()))
        ]
    );
    Ok(())
}

#[tokio::test]
async fn failed_import_does_not_prevent_signup_or_authentication() -> sqlx::Result<()> {
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;
    let source = Source(std::env::temp_dir().join(format!("broken-{}.db", rand::random::<u128>())));
    std::fs::write(&source.0, b"broken legacy database")?;
    let db = SqliteConnectOptions::new().in_memory(true);
    let config = Config {
        import_source: Some(source.0.clone()),
        ..Config::default()
    };
    let app = crate::router(db, config).await?;
    for action in ["signup", "login"] {
        let body = json!({"email":EMAIL, "name":"Alex", "password": PASSWORD, "confirm_password": PASSWORD});
        let req = Request::post(format!("/api/v1/auth/{action}"))
            .header("Content-Type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        let bytes = axum::body::to_bytes(res.into_body(), 4096).await.unwrap();
        let data: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(data["success"], true);
    }
    assert_eq!(std::fs::read(&source.0)?, b"broken legacy database");
    Ok(())
}
