use crate::{App, Reply, error, ok};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    response::{IntoResponse, Response},
};
use hmac::{Hmac, Mac};
use rand::{RngCore, rngs::OsRng};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::SqliteConnection;

pub enum AuthError {
    Invalid(&'static str),
    RegistrationClosed,
    Internal,
}

impl IntoResponse for AuthError {
    fn into_response(self) -> Response {
        match self {
            Self::Invalid(message) => error(400, message),
            Self::RegistrationClosed => error(403, REGISTRATION_CLOSED),
            Self::Internal => error(500, "Internal server error"),
        }
        .into_response()
    }
}

impl From<sqlx::Error> for AuthError {
    fn from(err: sqlx::Error) -> Self {
        eprintln!("Account database error: {err}");
        Self::Internal
    }
}

type Result<T> = std::result::Result<T, AuthError>;
type Body<T> = std::result::Result<Json<T>, JsonRejection>;
const INVALID_LOGIN: AuthError = AuthError::Invalid("Invalid username or password");
#[cfg(all(feature = "desktop", target_os = "linux"))]
const REGISTRATION_CLOSED: &str = "Registration is closed. Restart with thoughts --allow-registration to allow one more account, then reload.";
#[cfg(all(feature = "desktop", target_os = "macos"))]
const REGISTRATION_CLOSED: &str = "Registration is closed. Quit Thoughts, then run open -a Thoughts --args --allow-registration to allow one more account.";
#[cfg(all(feature = "desktop", windows))]
const REGISTRATION_CLOSED: &str = "Registration is closed. Restart with .\\thoughts.exe --allow-registration to allow one more account, then reload.";
#[cfg(not(feature = "desktop"))]
const REGISTRATION_CLOSED: &str = "Registration is closed. Ask the administrator to restart the server with ./thoughts-api --allow-registration to allow one more account, then reload this page.";

#[derive(Deserialize)]
pub struct Credentials {
    email: String,
    password: String,
}

#[derive(Deserialize)]
pub struct Signup {
    name: String,
    confirm_password: String,
    #[serde(flatten)]
    credentials: Credentials,
}

fn validate(input: &Credentials) -> Result<()> {
    if !(2..=250).contains(&input.email.trim().chars().count())
        || !(2..=1024).contains(&input.password.chars().count())
    {
        return Err(AuthError::Invalid("Invalid email or password length"));
    }
    Ok(())
}

// Bound expensive password work and keep it off the async worker threads.
async fn password_task<T: Send + 'static>(
    app: &App,
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    let slot = app
        .password_slots
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| AuthError::Internal)?;
    tokio::task::spawn_blocking(move || {
        let _slot = slot;
        work()
    })
    .await
    .map_err(|_| AuthError::Internal)?
}

fn hash_password(password: &str) -> Result<String> {
    Argon2::default()
        .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
        .map(|hash| hash.to_string())
        .map_err(|_| AuthError::Internal)
}

async fn registration_closed(app: &App) -> Result<bool> {
    Ok(sqlx::query_scalar("SELECT COUNT(*) >= ? FROM users")
        .bind(app.registration_limit)
        .fetch_one(&app.db)
        .await?)
}

pub async fn config(State(app): State<App>) -> Result<Reply> {
    let mut auth = json!(app.config.auth);
    let users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(&app.db)
        .await?;
    auth["first_run"] = json!(users == 0 && app.config.auth.create_account);
    if app.config.auth.create_account && users >= app.registration_limit {
        auth["registration_message"] = json!(REGISTRATION_CLOSED);
    }
    Ok(ok(
        json!({"appname": app.config.appname, "auth": auth, "sqlite":true,"databases":["postgres","mysql","sqlite"]}),
        "Authentication successful.",
    ))
}

pub async fn signup(State(app): State<App>, body: Body<Signup>) -> Result<Reply> {
    if !app.config.auth.create_account {
        return Err(AuthError::Invalid("Create account disabled"));
    }
    if registration_closed(&app).await? {
        return Err(AuthError::RegistrationClosed);
    }
    let Json(Signup {
        name,
        confirm_password,
        credentials,
    }) = body.map_err(|_| AuthError::Invalid("Invalid signup request"))?;
    validate(&credentials)?;
    let name = name.trim();
    if !(2..=250).contains(&name.chars().count()) {
        return Err(AuthError::Invalid("Invalid name"));
    }
    let Credentials { email, password } = credentials;
    let email = email.trim();
    if password != confirm_password {
        return Err(AuthError::Invalid("Password does not match"));
    }
    let hash = password_task(&app, move || hash_password(&password)).await?;
    let mut tx = app.db.begin().await?;
    // Recheck inside the write statement so concurrent requests cannot both claim a slot.
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO users (name,email,password_hash)
         SELECT ?,?,? WHERE (SELECT COUNT(*) FROM users) < ? RETURNING id",
    )
    .bind(name)
    .bind(email)
    .bind(hash)
    .bind(app.registration_limit)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| {
        if err
            .as_database_error()
            .is_some_and(|db| db.is_unique_violation())
        {
            AuthError::Invalid("Account with same email already exists.")
        } else {
            AuthError::from(err)
        }
    })?
    .ok_or(AuthError::RegistrationClosed)?;
    let token = new_session(&mut tx, id).await?;
    tx.commit().await?;
    Ok(ok(
        json!({"token": token, "user": {"id":id,"name": name, "email": email}}),
        "Account created successful.",
    ))
}

pub async fn login(State(app): State<App>, body: Body<Credentials>) -> Result<Reply> {
    if !app.config.auth.login {
        return Err(AuthError::Invalid("Login disabled"));
    }
    let Json(input) = body.map_err(|_| AuthError::Invalid("Invalid login request"))?;
    validate(&input)?;
    let Credentials { email, password } = input;
    let email = email.trim();
    let (id, name, hash) = sqlx::query_as::<_, (i64, String, String)>(
        "SELECT id,name,password_hash FROM users WHERE email=? AND deleted_at IS NULL",
    )
    .bind(email)
    .fetch_optional(&app.db)
    .await?
    .ok_or(INVALID_LOGIN)?;
    let upgrade = password_task(&app, move || {
        if let Some(legacy) = hash.strip_prefix("js-hmac-sha256:") {
            // Match the original JS verifier only for imported accounts.
            let mut expected = [0u8; 32];
            hex::decode_to_slice(legacy, &mut expected).map_err(|_| INVALID_LOGIN)?;
            let mut mac =
                Hmac::<Sha256>::new_from_slice(b"secret").map_err(|_| AuthError::Internal)?;
            mac.update(password.as_bytes());
            mac.verify_slice(&expected).map_err(|_| INVALID_LOGIN)?;
            return Ok(Some((hash, hash_password(&password)?)));
        }
        let parsed = PasswordHash::new(&hash).map_err(|_| AuthError::Internal)?;
        Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .map_err(|_| INVALID_LOGIN)?;
        Ok(None)
    })
    .await?;
    let mut tx = app.db.begin().await?;
    if let Some((previous, upgraded)) = upgrade {
        let result = sqlx::query(
            "UPDATE users SET password_hash=?, updated_at=CURRENT_TIMESTAMP
             WHERE id=? AND password_hash=? AND deleted_at IS NULL",
        )
        .bind(upgraded)
        .bind(id)
        .bind(previous)
        .execute(&mut *tx)
        .await?;
        if result.rows_affected() != 1 {
            return Err(INVALID_LOGIN);
        }
    }
    let token = new_session(&mut tx, id).await?;
    tx.commit().await?;
    Ok(ok(
        json!({"token":token, "user":{"id":id,"name": name, "email":email}}),
        "Authentication successful.",
    ))
}

async fn new_session(db: &mut SqliteConnection, id: i64) -> Result<String> {
    let mut bytes = [0u8; 32];
    OsRng
        .try_fill_bytes(&mut bytes)
        .map_err(|_| AuthError::Internal)?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    sqlx::query("INSERT INTO auth_sessions(token_hash,user_id) VALUES(?,?)")
        .bind(Sha256::digest(token.as_bytes()).to_vec())
        .bind(id)
        .execute(db)
        .await?;
    Ok(token)
}

pub(crate) fn token_hash(headers: &HeaderMap) -> Result<Vec<u8>> {
    let token = headers
        .get(AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .ok_or(AuthError::Invalid("Login required"))?;
    Ok(Sha256::digest(token.as_bytes()).to_vec())
}

pub async fn logout(State(app): State<App>, headers: HeaderMap) -> Result<Reply> {
    if let Ok(hash) = token_hash(&headers) {
        sqlx::query("DELETE FROM auth_sessions WHERE token_hash=?")
            .bind(&hash)
            .execute(&app.db)
            .await?;
        app.editors.logout(&hash);
    }
    Ok(ok(json!(null), "Signed out."))
}

pub async fn require_user(
    State(app): State<App>,
    mut request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    // The chat transport parses any HTTP 200 response as SSE. Axios uses the JS JSON envelope.
    let stream = request.uri().path().ends_with("/generate/chat");
    let failure = |status: StatusCode, message| {
        let http_status = if stream { status } else { StatusCode::OK };
        (http_status, error(status.as_u16(), message)).into_response()
    };
    let Ok(hash) = token_hash(request.headers()) else {
        return failure(StatusCode::UNAUTHORIZED, "Authentication failed");
    };
    match sqlx::query_scalar::<_, i64>(
        "SELECT u.id FROM users u JOIN auth_sessions s ON u.id=s.user_id
         WHERE s.token_hash=? AND u.deleted_at IS NULL",
    )
    .bind(hash)
    .fetch_optional(&app.db)
    .await
    {
        Ok(Some(id)) => {
            request.extensions_mut().insert(id);
            next.run(request).await
        }
        Ok(None) => failure(StatusCode::UNAUTHORIZED, "Authentication failed"),
        Err(err) => {
            eprintln!("Account database error: {err}");
            failure(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
        }
    }
}

pub async fn account(State(app): State<App>, headers: HeaderMap) -> Result<Reply> {
    let (id, name, email) = sqlx::query_as::<_, (i64, String, String)>(
        "SELECT u.id,u.name,u.email FROM users u JOIN auth_sessions s ON s.user_id=u.id
         WHERE s.token_hash=? AND u.deleted_at IS NULL",
    )
    .bind(token_hash(&headers)?)
    .fetch_optional(&app.db)
    .await?
    .ok_or(AuthError::Invalid("Login required"))?;
    Ok(ok(
        json!({"id":id, "name":name,"email":email}),
        "Authentication successful.",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use tower::ServiceExt;

    #[tokio::test]
    async fn streaming_auth_errors_use_http_status_and_json_clients_keep_envelopes() {
        let app = crate::router(
            sqlx::sqlite::SqliteConnectOptions::new().in_memory(true),
            crate::config::Config::default(),
        )
        .await
        .unwrap();
        for (path, status) in [
            ("generate/chat", StatusCode::UNAUTHORIZED),
            ("query", StatusCode::OK),
        ] {
            let request = Request::post(format!("/api/v1/tools/{path}"))
                .header(AUTHORIZATION, "Bearer revoked")
                .body(Body::empty())
                .unwrap();
            let response = app.clone().oneshot(request).await.unwrap();
            assert_eq!(response.status(), status);
            let data = to_bytes(response.into_body(), 4096).await.unwrap();
            let envelope: serde_json::Value = serde_json::from_slice(&data).unwrap();
            assert_eq!(envelope["status"], 401);
        }
        let closed = AuthError::RegistrationClosed.into_response();
        let data = to_bytes(closed.into_body(), 4096).await.unwrap();
        let envelope: serde_json::Value = serde_json::from_slice(&data).unwrap();
        assert_eq!(envelope["status"], 403);
    }
}
