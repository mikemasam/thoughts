use super::*;
use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use tower::ServiceExt;

async fn api(config: Config) -> Router {
    router(SqliteConnectOptions::new().in_memory(true), config)
        .await
        .unwrap()
}

async fn request(app: &Router, route: &str, body: Option<Value>, token: Option<&str>) -> Value {
    let mut req = Request::builder().uri(format!("/api/v1/auth/{route}"));
    if let Some(token) = token {
        req = req.header("Authorization", format!("Bearer {token}"));
    }
    let req = match body {
        Some(body) => req
            .method("POST")
            .header("Content-Type", "application/json")
            .body(Body::from(body.to_string())),
        None => req.body(Body::empty()),
    }
    .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), 200);
    let bytes = to_bytes(res.into_body(), 8192).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn signup_and_login_issue_distinct_working_tokens() {
    let app = api(Config::default()).await;
    let signup = json!({"name":"Alex","email":"alex@example.org","password":"example password","confirm_password":"example password"});
    let created = request(&app, "signup", Some(signup.clone()), None).await;
    assert_eq!(created["success"], true);
    let token = created["data"]["token"].as_str().unwrap();
    let duplicate = request(&app, "signup", Some(signup), None).await;
    assert_eq!(duplicate["success"], false);
    let public = request(&app, "config", None, None).await;
    assert_eq!(
        public["data"]["auth"]["registration_message"],
        duplicate["message"]
    );
    assert!(
        duplicate["message"]
            .as_str()
            .unwrap()
            .contains("--allow-registration")
    );
    let account = request(&app, "account", None, Some(token)).await;
    assert_eq!(
        account["data"],
        json!({"id":1,"email":"alex@example.org","name":"Alex"})
    );
    let login = request(
        &app,
        "login",
        Some(json!({"email":"alex@example.org","password":"example password"})),
        None,
    )
    .await;
    let second = login["data"]["token"].as_str().unwrap();
    assert_ne!(second, token);
    assert_eq!(request(&app, "account", None, Some(second)).await, account);
    let bad = request(
        &app,
        "login",
        Some(json!({"email":"alex@example.org","password":"incorrect"})),
        None,
    )
    .await;
    assert_eq!(bad["success"], false);
    assert!(bad["data"].is_null());
}

#[tokio::test]
async fn startup_flag_allows_one_additional_signup_even_with_concurrent_requests() {
    let path =
        std::env::temp_dir().join(format!("thoughts-register-{}.db", rand::random::<u128>()));
    let options = SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true);
    let app = router(options.clone(), Config::default()).await.unwrap();
    let signup = |name: &str| {
        json!({
            "name": name, "email": format!("{name}@example.org"),
            "password": "test password", "confirm_password": "test password"
        })
    };
    let first = request(&app, "signup", Some(signup("Alex")), None).await;
    assert_eq!(first["success"], true);
    drop(app);

    let config = Config {
        allow_registration: true,
        ..Config::default()
    };
    let app = router(options.clone(), config).await.unwrap();
    let duplicate = request(&app, "signup", Some(signup("Alex")), None).await;
    assert_eq!(duplicate["success"], false);
    let (one, two) = tokio::join!(
        request(&app, "signup", Some(signup("Sam")), None),
        request(&app, "signup", Some(signup("Robin")), None)
    );
    assert_ne!(one["success"], two["success"]);
    let public = request(&app, "config", None, None).await;
    assert!(public["data"]["auth"]["registration_message"].is_string());
    drop(app);

    let app = router(options, Config::default()).await.unwrap();
    let third = request(&app, "signup", Some(signup("Taylor")), None).await;
    assert_eq!(third["success"], false);
    drop(app);
    std::fs::remove_file(path).unwrap();
}

#[tokio::test]
async fn sessions_survive_restarts_and_logout_revokes_only_the_current_token() {
    let path = std::env::temp_dir().join(format!("thoughts-{}.db", rand::random::<u128>()));
    std::fs::File::create_new(&path).unwrap();
    let open = || {
        router(
            SqliteConnectOptions::new().filename(&path),
            Config::default(),
        )
    };

    let app = open().await.unwrap();
    let credentials = json!({"email":"alex@example.org","password":"example password"});
    let mut signup = credentials.clone();
    signup["name"] = json!("Alex");
    signup["confirm_password"] = credentials["password"].clone();
    let created = request(&app, "signup", Some(signup), None).await;
    let first = created["data"]["token"].as_str().unwrap();
    let login = request(&app, "login", Some(credentials), None).await;
    let second = login["data"]["token"].as_str().unwrap();
    drop(app);

    let app = open().await.unwrap();
    for token in [first, second] {
        let account = request(&app, "account", None, Some(token)).await;
        assert_eq!(account["data"]["email"], "alex@example.org");
    }
    let logout = request(&app, "logout", Some(json!({})), Some(first)).await;
    assert_eq!(logout["success"], true);
    assert_eq!(
        request(&app, "account", None, Some(first)).await["success"],
        false
    );
    drop(app);

    let app = open().await.unwrap();
    let revoked = request(&app, "account", None, Some(first)).await;
    let active = request(&app, "account", None, Some(second)).await;
    assert_eq!(revoked["success"], false);
    assert!(revoked["data"].is_null());
    assert_eq!(active["data"]["email"], "alex@example.org");
    drop(app);
    std::fs::remove_file(path).unwrap();
}

#[tokio::test]
async fn rejects_missing_credentials_invalid_tokens_and_mismatched_passwords() {
    let app = api(Config::default()).await;
    for token in [None, Some("invalid")] {
        assert_eq!(
            request(&app, "account", None, token).await["success"],
            false
        );
    }
    assert_eq!(
        request(&app, "login", Some(json!({})), None).await["status"],
        400
    );
    let input = json!({"name":"Alex","email":"alex@example.org","password":"first","confirm_password":"second"});
    assert_eq!(
        request(&app, "signup", Some(input), None).await["message"],
        "Password does not match"
    );
}

#[tokio::test]
async fn config_exposes_only_public_fields_and_enforces_flags() {
    let config = serde_yaml_ng::from_str(
        "appname: Local\nauth:\n  login: false\n  create_account: false\nai:\n  api_key: private",
    )
    .unwrap();
    let app = api(config).await;
    let public = request(&app, "config", None, None).await;
    assert_eq!(
        public["data"],
        json!({"appname":"Local","sqlite":true,"databases":["postgres","mysql","sqlite"],"auth":{"login":false,"create_account":false}})
    );
    assert_eq!(
        request(&app, "signup", Some(json!({})), None).await["message"],
        "Create account disabled"
    );
    assert_eq!(
        request(&app, "login", Some(json!({})), None).await["message"],
        "Login disabled"
    );
}
