use std::{io, path::PathBuf};

mod legacy;
#[cfg(unix)]
mod unix;
#[cfg(windows)]
pub(crate) mod windows;

pub fn cleanup() {
    if let Err(err) = legacy::remove() {
        eprintln!("Could not remove the previous Thoughts service: {err}");
    }
}

pub fn manage(action: &str) -> io::Result<()> {
    if matches!(action, "install" | "start" | "restart") {
        cleanup();
    }
    #[cfg(unix)]
    return unix::manage(action);
    #[cfg(windows)]
    return windows::manage(action);
}

fn key_file(database: Option<&std::path::Path>) -> io::Result<PathBuf> {
    let dir = database
        .and_then(|db| db.parent().map(PathBuf::from))
        .or_else(crate::import::installed_directory)
        .ok_or_else(|| io::Error::other("Cannot locate the service data directory"))?;
    Ok(dir.join("thoughts-rust-service.key"))
}

// Only attach the desktop to a server that can prove it owns this installation.
// A different process on the same port must never receive the browser's saved login.
fn proof(secret: &[u8], challenge: &str) -> String {
    use hmac::{Hmac, Mac};
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(secret).unwrap();
    mac.update(challenge.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn identify(app: axum::Router, database: Option<&std::path::Path>) -> io::Result<axum::Router> {
    use std::io::Write;
    let path = key_file(database)?;
    let secret = rand::random::<[u8; 32]>();
    // Replace any stale key without following a link or inheriting its permissions.
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_file() && meta.len() == 32 => std::fs::remove_file(&path)?,
        Ok(_) => return Err(io::Error::other("Unexpected file at the service key path")),
        Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
        _ => {}
    }
    let mut options = std::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)?.write_all(&secret)?;
    Ok(app.route(
        "/api/v1/service/{challenge}",
        axum::routing::get(
            move |axum::extract::Path(challenge): axum::extract::Path<String>| async move {
                proof(&secret, &challenge)
            },
        ),
    ))
}

#[cfg(feature = "desktop")]
pub async fn running(port: u16) -> bool {
    async fn verify(port: u16) -> Option<bool> {
        let secret = std::fs::read(key_file(None).ok()?).ok()?;
        if secret.len() != 32 {
            return None;
        }
        let challenge = uuid::Uuid::new_v4().to_string();
        let response = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(2))
            .build()
            .ok()?
            .get(format!(
                "http://127.0.0.1:{port}/api/v1/service/{challenge}"
            ))
            .send()
            .await
            .ok()?;
        if response.content_length() != Some(64) || !response.status().is_success() {
            return None;
        }
        Some(response.text().await.ok()? == proof(&secret, &challenge))
    }
    verify(port).await.unwrap_or(false)
}
