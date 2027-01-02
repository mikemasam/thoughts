use crate::{App, Reply, error, network, ok, sqlite};
use axum::{
    Extension, Json, Router,
    extract::{Path, Query, State, rejection::JsonRejection},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{SqliteConnection, SqlitePool};
use std::path::PathBuf;

pub async fn upgrade(db: &SqlitePool) -> sqlx::Result<()> {
    sqlx::raw_sql(include_str!("network.sql"))
        .execute(db)
        .await?;
    if let Err(err) = restore_network(db).await {
        eprintln!("Network credentials could not be restored from the JS snapshot: {err}");
    }
    Ok(())
}

// Older Rust versions imported the profiles without their network credentials.
async fn restore_network(db: &SqlitePool) -> sqlx::Result<()> {
    let needs_restore: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM server_connections s
         LEFT JOIN network_connections n ON n.server_connection_id=s.id
         WHERE s.dbtype IN ('postgres','mysql') AND n.server_connection_id IS NULL)",
    )
    .fetch_one(db)
    .await?;
    if needs_restore {
        let mut tx = db.begin().await?;
        sqlx::raw_sql(include_str!("import_connection_map.sql"))
            .execute(&mut *tx)
            .await?;
        sqlx::raw_sql(include_str!("restore_network.sql"))
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
    }
    Ok(())
}

pub fn routes() -> Router<App> {
    Router::new()
        .route("/connections", get(list).post(create))
        .route("/connections/test", post(test))
        .route("/connections/sample", post(sample))
        .route("/connections/{id}", get(detail).put(update).delete(archive))
        .route(
            "/connections/{id}/read-only",
            get(read_only).patch(set_read_only),
        )
}

#[derive(Deserialize)]
struct Page {
    page: Option<u32>,
    per_page: Option<u32>,
}

#[derive(Default, Deserialize)]
struct Connection {
    id: Option<i64>,
    name: String,
    dbtype: String,
    dbname: String,
    #[serde(default)]
    hostname: String,
    #[serde(default)]
    port: Value,
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    clear_password: bool,
}

#[derive(Clone)]
pub struct Profile {
    pub dbtype: String,
    pub dbname: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub read_only: bool,
}

impl Profile {
    pub fn database_name<'a>(&'a self, dbname: Option<&'a str>) -> &'a str {
        if self.dbtype == "sqlite" {
            return &self.dbname;
        }
        dbname
            .filter(|name| !name.trim().is_empty())
            .unwrap_or(&self.dbname)
    }

    fn same_server(&self, other: &Self) -> bool {
        self.dbtype == other.dbtype
            && self.hostname == other.hostname
            && self.port == other.port
            && self.username == other.username
    }

    async fn save_network(&self, db: &mut SqliteConnection, id: i64) -> Result<(), Reply> {
        if self.dbtype == "sqlite" {
            return Ok(());
        }
        sqlx::query(
            "INSERT INTO network_connections(server_connection_id,hostname,port,username,password)
             VALUES(?,?,?,?,?) ON CONFLICT(server_connection_id) DO UPDATE SET
             hostname=excluded.hostname,port=excluded.port,username=excluded.username,password=excluded.password",
        )
        .bind(id).bind(&self.hostname).bind(i64::from(self.port)).bind(&self.username).bind(&self.password)
        .execute(db).await.map_err(db_error)?;
        Ok(())
    }
}

#[derive(Deserialize)]
struct Access {
    read_only: bool,
}

fn db_error(err: sqlx::Error) -> Reply {
    eprintln!("Connection database error: {err}");
    error(500, "Internal server error")
}

fn missing() -> Reply {
    error(404, "Connection not found")
}

async fn resolve(filename: String) -> Result<PathBuf, Reply> {
    let path = PathBuf::from(filename);
    if !path.is_absolute() {
        return Err(error(
            400,
            "Enter an absolute SQLite file path on the server",
        ));
    }
    tokio::task::spawn_blocking(move || {
        let invalid = || error(400, "Select an existing SQLite file on the server");
        let path = path.canonicalize().map_err(|_| invalid())?;
        if !path.is_file() {
            return Err(invalid());
        }
        Ok(path)
    })
    .await
    .map_err(|_| error(500, "Could not check SQLite file"))?
}

async fn canonical_name(filename: String) -> Result<String, Reply> {
    resolve(filename)
        .await?
        .into_os_string()
        .into_string()
        .map_err(|_| error(400, "SQLite file path must be valid UTF-8"))
}

fn port(input: &Value, dbtype: &str) -> Result<u16, Reply> {
    let invalid = || {
        error(
            400,
            "Enter a valid port from 1 to 65535, or 0 for the default",
        )
    };
    let number = match input {
        Value::Null => 0,
        Value::String(s) if s.trim().is_empty() => 0,
        Value::String(s) => s.trim().parse::<u16>().map_err(|_| invalid())?,
        Value::Number(n) => n
            .as_u64()
            .and_then(|p| u16::try_from(p).ok())
            .ok_or_else(invalid)?,
        _ => return Err(invalid()),
    };
    Ok(match (number, dbtype) {
        (0, "postgres") => 5432,
        (0, "mysql") => 3306,
        _ => number,
    })
}

async fn validate(
    input: Connection,
    previous: Option<&Profile>,
) -> Result<(String, Profile), Reply> {
    let name = input.name.trim().to_owned();
    let mut profile = Profile {
        dbtype: input.dbtype,
        dbname: input.dbname.trim().to_owned(),
        hostname: input.hostname.trim().to_owned(),
        username: input.username.trim().to_owned(),
        password: input.password,
        port: 0,
        read_only: previous.is_some_and(|profile| profile.read_only),
    };
    if !(2..=250).contains(&name.chars().count())
        || profile.dbname.is_empty()
        || profile.dbname.contains('\0')
    {
        return Err(error(
            400,
            "Provide a connection name and database name or SQLite path",
        ));
    }
    if let Some(old) = previous
        && (old.dbtype == "sqlite") != (profile.dbtype == "sqlite")
    {
        return Err(error(
            400,
            "Create a new connection to switch between SQLite and a network database",
        ));
    }
    match profile.dbtype.as_str() {
        "sqlite" => {
            profile.dbname = canonical_name(profile.dbname).await?;
            sqlite::tables(std::path::Path::new(&profile.dbname))
                .await
                .map_err(|_| error(400, "Could not read the SQLite database"))?;
        }
        "mysql" | "postgres" => {
            if profile.hostname.is_empty()
                || profile.username.is_empty()
                || profile.hostname.contains(['\0', '/', '\\'])
                || profile.username.contains('\0')
                || profile.password.contains('\0')
            {
                return Err(error(400, "Enter a database hostname and username"));
            }
            profile.port = port(&input.port, &profile.dbtype)?;
            if input.clear_password && !profile.password.is_empty() {
                return Err(error(400, "Enter a new password or clear the saved password, not both"));
            }
            if let Some(old) = previous
                && !input.clear_password
                && profile.password.is_empty()
                && profile.same_server(old)
            {
                profile.password.clone_from(&old.password);
            }
        }
        _ => return Err(error(400, "Unsupported database type")),
    }
    Ok((name, profile))
}

// Never include a stored password in API responses.
type Row = (i64, String, String, bool, String, String, u16, String);
const SELECT: &str = "SELECT s.id,s.name,s.dbname,s.access_control,s.dbtype,
    coalesce(n.hostname,''),coalesce(n.port,0),coalesce(n.username,'')
    FROM server_connections s LEFT JOIN network_connections n ON n.server_connection_id=s.id
    WHERE s.user_id=? AND s.status='ACTIVE' AND s.dbtype IN ('sqlite','postgres','mysql')";

fn item((id, name, dbname, access_control, dbtype, hostname, port, username): Row) -> Value {
    json!({"id":id,"name":name,"dbname":dbname,"dbtype":dbtype,"status":"ACTIVE",
           "access_control":access_control,"hostname":hostname,"username":username,"port":port})
}

async fn find(app: &App, user: i64, id: i64) -> Result<Profile, Reply> {
    let (dbtype,dbname,read_only,hostname,port,username,password) = sqlx::query_as(
        "SELECT s.dbtype,s.dbname,s.access_control,coalesce(n.hostname,''),coalesce(n.port,0),
         coalesce(n.username,''),coalesce(n.password,'') FROM server_connections s
         LEFT JOIN network_connections n ON n.server_connection_id=s.id
         WHERE s.id=? AND s.user_id=? AND s.status='ACTIVE' AND s.dbtype IN ('sqlite','postgres','mysql')",
    ).bind(id).bind(user).fetch_optional(&app.db).await.map_err(db_error)?.ok_or_else(missing)?;
    Ok(Profile {
        dbtype,
        dbname,
        read_only,
        hostname,
        port,
        username,
        password,
    })
}

pub async fn profile(app: &App, user: i64, id: i64) -> Result<Profile, Reply> {
    let mut saved = find(app, user, id).await?;
    if saved.dbtype == "sqlite" {
        saved.dbname = canonical_name(saved.dbname).await?;
    } else if saved.hostname.is_empty() || saved.username.is_empty() || saved.port == 0 {
        return Err(error(
            400,
            "Edit this connection to supply its network credentials",
        ));
    }
    Ok(saved)
}

async fn list(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Query(params): Query<Page>,
) -> Result<Reply, Reply> {
    let page = params.page.unwrap_or(1).max(1);
    let per_page = params.per_page.unwrap_or(10).clamp(1, 100);
    let rows = sqlx::query_as::<_, Row>(&format!("{SELECT} ORDER BY s.id DESC LIMIT ? OFFSET ?"))
        .bind(user)
        .bind(i64::from(per_page))
        .bind(i64::from(page - 1) * i64::from(per_page))
        .fetch_all(&app.db)
        .await
        .map_err(db_error)?;
    let data: Vec<_> = rows.into_iter().map(item).collect();
    Ok(ok(
        json!({"data":data,"page":page,"per_page":per_page}),
        "Ok",
    ))
}

async fn detail(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
) -> Result<Reply, Reply> {
    let row = sqlx::query_as(&format!("{SELECT} AND s.id=?"))
        .bind(user)
        .bind(id)
        .fetch_optional(&app.db)
        .await
        .map_err(db_error)?
        .ok_or_else(missing)?;
    Ok(ok(item(row), "Ok"))
}

type Input = Result<Json<Connection>, JsonRejection>;

async fn test(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    body: Input,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid connection details"))?;
    let previous = match input.id {
        Some(id) => Some(find(&app, user, id).await?),
        None => None,
    };
    let (_, data) = match validate(input, previous.as_ref()).await {
        Ok(profile) => profile,
        Err(reply) => return Ok(ok(json!({"connected":false,"message":reply.0["message"]}), "Ok")),
    };
    if data.dbtype != "sqlite" && let Err(message) = network::open(&data, &data.dbname).await {
        return Ok(ok(json!({"connected":false,"message":message}), "Ok"));
    }
    Ok(ok(json!({"connected":true,"message":"Connected"}), "Ok"))
}

// Keep the editable sample separate from the account database. Never reseed
// an existing file, even if its connection was removed from the workspace.
async fn sample(State(app): State<App>, Extension(user): Extension<i64>) -> Result<Reply, Reply> {
    let path = app
        .db
        .connect_options()
        .get_filename()
        .with_file_name(format!("thoughts-coffee-{user}.sqlite"));
    let failed = || error(500, "Could not create the sample database");
    match std::fs::File::create_new(&path) {
        Ok(_) => {
            let result = async {
                let mut db = sqlite::open(&path, false).await?;
                sqlx::Executor::execute(&mut db, include_str!("sample.sql"))
                    .await
                    .map_err(|e| e.to_string())?;
                Ok::<_, String>(())
            }
            .await;
            if result.is_err() {
                let _ = std::fs::remove_file(&path);
                return Err(failed());
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err(failed()),
    }
    let path = path.canonicalize().map_err(|_| failed())?;
    let dbname = path.to_str().ok_or_else(failed)?;
    let tables = sqlite::tables(&path).await.map_err(|_| failed())?;
    if !tables.iter().any(|(name, _)| name == "orders") {
        return Err(error(
            409,
            "The existing sample has no orders table. Open it as a SQLite file.",
        ));
    }
    let mut tx = app
        .db
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(db_error)?;
    let id: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM server_connections WHERE user_id=? AND dbname=? AND dbtype='sqlite' AND status='ACTIVE'"
    ).bind(user).bind(dbname).fetch_optional(&mut *tx).await.map_err(db_error)?;
    let id = match id {
        Some(id) => id,
        None => sqlx::query_scalar::<_, i64>(
            "INSERT INTO server_connections(user_id,name,dbname,dbtype,access_control)
             VALUES (?, 'Coffee shop', ?, 'sqlite', 0) RETURNING id",
        )
        .bind(user)
        .bind(dbname)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_error)?,
    };
    tx.commit().await.map_err(db_error)?;
    Ok(ok(json!({"id": id, "dbname": dbname}), "Sample ready"))
}

async fn create(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    body: Input,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid connection details"))?;
    let (name, data) = validate(input, None).await?;
    let mut tx = app.db.begin().await.map_err(db_error)?;
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO server_connections(user_id,name,dbname,dbtype,access_control)
         VALUES (?,?,?,?,?) RETURNING id",
    )
    .bind(user)
    .bind(name)
    .bind(&data.dbname)
    .bind(&data.dbtype)
    .bind(data.read_only)
    .fetch_one(&mut *tx)
    .await
    .map_err(db_error)?;
    data.save_network(&mut tx, id).await?;
    tx.commit().await.map_err(db_error)?;
    Ok(ok(json!([{"id":id}]), "Ok"))
}

async fn update(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
    body: Input,
) -> Result<Reply, Reply> {
    let Json(input) = body.map_err(|_| error(400, "Invalid connection details"))?;
    let previous = find(&app, user, id).await?;
    let (name, data) = validate(input, Some(&previous)).await?;
    let mut tx = app.db.begin().await.map_err(db_error)?;
    let result = sqlx::query(
        "UPDATE server_connections SET name=?, dbname=?, dbtype=?
        WHERE id=? AND user_id=? AND status='ACTIVE'",
    )
    .bind(name)
    .bind(&data.dbname)
    .bind(&data.dbtype)
    .bind(id)
    .bind(user)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    if result.rows_affected() == 0 {
        return Err(missing());
    }
    data.save_network(&mut tx, id).await?;
    tx.commit().await.map_err(db_error)?;
    app.editors.invalidate(id);
    Ok(ok(json!(1), "Ok"))
}

async fn archive(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
) -> Result<Reply, Reply> {
    let result = sqlx::query("UPDATE server_connections SET status='ARCHIVED' WHERE id=? AND user_id=? AND status='ACTIVE'")
        .bind(id).bind(user).execute(&app.db).await.map_err(db_error)?;
    if result.rows_affected() == 0 {
        return Err(missing());
    }
    app.editors.invalidate(id);
    Ok(ok(Value::Null, "Connection archived"))
}

async fn read_only(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
) -> Result<Reply, Reply> {
    Ok(ok(
        json!({"read_only":find(&app,user,id).await?.read_only}),
        "Ok",
    ))
}

async fn set_read_only(
    State(app): State<App>,
    Extension(user): Extension<i64>,
    Path(id): Path<i64>,
    body: Result<Json<Access>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(access) = body.map_err(|_| error(400, "Expected a read_only flag"))?;
    let result = sqlx::query("UPDATE server_connections SET access_control=? WHERE id=? AND user_id=? AND status='ACTIVE'")
        .bind(access.read_only).bind(id).bind(user).execute(&app.db).await.map_err(db_error)?;
    if result.rows_affected() == 0 {
        return Err(missing());
    }
    Ok(ok(json!({"read_only":access.read_only}), "Ok"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::{Connection as _, SqliteConnection, sqlite::SqliteConnectOptions};

    #[tokio::test]
    async fn accepts_absolute_sqlite_files_and_rejects_relative_paths() {
        assert!(resolve("sample.db".into()).await.is_err());
        let dir = std::env::temp_dir().join(format!("thoughts-{}", rand::random::<u128>()));
        std::fs::create_dir(&dir).unwrap();
        assert!(resolve(dir.to_str().unwrap().into()).await.is_err());
        let path = dir.join("sample.db");
        assert!(resolve(path.to_str().unwrap().into()).await.is_err());
        let mut db = SqliteConnection::connect_with(
            &SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true),
        )
        .await
        .unwrap();
        sqlx::query("CREATE TABLE items(id INTEGER PRIMARY KEY)")
            .execute(&mut db)
            .await
            .unwrap();
        db.close().await.unwrap();
        let (_, data) = validate(
            Connection {
                name: "Example".into(),
                dbtype: "sqlite".into(),
                dbname: dir.join("./sample.db").to_str().unwrap().into(),
                ..Connection::default()
            },
            None,
        )
        .await
        .unwrap();
        assert_eq!(PathBuf::from(data.dbname), path.canonicalize().unwrap());
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[tokio::test]
    async fn incomplete_snapshot_does_not_block_a_network_profile_edit() -> sqlx::Result<()> {
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        sqlx::raw_sql(include_str!("schema.sql"))
            .execute(&db)
            .await?;
        sqlx::raw_sql(
            "INSERT INTO users(id,name,email,password_hash) VALUES(1,'Alex','alex','test');
             CREATE TABLE js_data_users AS SELECT id FROM users;
             CREATE TABLE js_data_server_connections(id INTEGER,user_id INTEGER,dbtype TEXT);
             INSERT INTO js_data_server_connections VALUES (1,1,'postgres');
             INSERT INTO server_connections(id,user_id,name,dbname,dbtype)
             VALUES(1,1,'Local','postgres','postgres');",
        )
        .execute(&db)
        .await?;
        upgrade(&db).await?;
        let app = App {
            db,
            config: crate::config::Config::default(),
            registration_limit: 1,
            editors: Default::default(),
            password_slots: std::sync::Arc::new(tokio::sync::Semaphore::new(1)),
        };
        assert!(profile(&app, 1, 1).await.is_err());
        let data = Connection {
            name: "Local".into(),
            dbtype: "postgres".into(),
            dbname: "postgres".into(),
            hostname: "localhost".into(),
            username: "postgres".into(),
            password: "test-password".into(),
            ..Connection::default()
        };
        let response = update(State(app.clone()), Extension(1), Path(1), Ok(Json(data)))
            .await
            .unwrap();
        assert_eq!(response.0["success"], true);
        let saved = profile(&app, 1, 1).await.unwrap();
        assert_eq!(saved.port, 5432);
        assert_eq!(saved.password, "test-password");
        Ok(())
    }

    #[tokio::test]
    async fn restores_network_profiles_once_and_keeps_passwords_private() -> sqlx::Result<()> {
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        sqlx::raw_sql(include_str!("schema.sql"))
            .execute(&db)
            .await?;
        sqlx::raw_sql(
            "INSERT INTO users(id,name,email,password_hash) VALUES(7,'Sam','sam','a'),(8,'Tom','tom','b');
             CREATE TABLE js_data_users AS SELECT id FROM users;
             CREATE TABLE js_data_server_connections(id INTEGER,user_id INTEGER,dbtype TEXT,hostname TEXT,port TEXT,username TEXT,password TEXT);
             INSERT INTO js_data_server_connections VALUES (1,NULL,'mysql','db','0','reader','sample');
             INSERT INTO server_connections(id,user_id,name,dbname,dbtype) VALUES(1,7,'Test','db1','mysql'),(3,8,'Test','db1','mysql');"
        ).execute(&db).await?;
        upgrade(&db).await?;
        let app = App {
            db: db.clone(),
            config: crate::config::Config::default(),
            registration_limit: 1,
            editors: Default::default(),
            password_slots: std::sync::Arc::new(tokio::sync::Semaphore::new(1)),
        };
        assert!(profile(&app, 7, 3).await.is_err());
        let old = profile(&app, 8, 3).await.unwrap();
        assert_eq!(old.password, "sample");
        assert_eq!(old.port, 3306);
        let detail = detail(State(app.clone()), Extension(8), Path(3))
            .await
            .unwrap();
        assert!(detail.0["data"].get("password").is_none());
        let edit = |host: &str| Connection {
            name: "Demo".into(),
            dbtype: "mysql".into(),
            dbname: "db1".into(),
            hostname: host.into(),
            username: "reader".into(),
            ..Connection::default()
        };
        assert_eq!(
            validate(edit("db"), Some(&old)).await.unwrap().1.password,
            "sample"
        );
        let mut clear = edit("db");
        clear.clear_password = true;
        assert!(validate(clear, Some(&old)).await.unwrap().1.password.is_empty());
        assert!(
            validate(edit("another"), Some(&old))
                .await
                .unwrap()
                .1
                .password
                .is_empty()
        );
        sqlx::query(
            "UPDATE network_connections SET password='edited' WHERE server_connection_id=3",
        )
        .execute(&db)
        .await?;
        upgrade(&db).await?;
        assert_eq!(profile(&app, 8, 3).await.unwrap().password, "edited");
        assert_eq!(profile(&app, 7, 1).await.unwrap().password, "sample");
        Ok(())
    }
}
