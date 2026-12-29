use axum::Extension;
use semver::Version;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    io::Write,
    path::Path,
    process::Command,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const CURRENT: &str = env!("CARGO_PKG_VERSION");
const LATEST: &str = "https://api.github.com/repos/mikemasam/thoughts/releases/latest";
const DOWNLOADS: &str = "https://github.com/mikemasam/thoughts/releases/download";
const MAX_SIZE: u64 = 256 * 1024 * 1024;
#[cfg(windows)]
const COMMAND: &str = r#"& "$env:ProgramFiles\Thoughts\thoughts.exe" --update"#;
#[cfg(target_os = "macos")]
const COMMAND: &str = "/Applications/Thoughts.app/Contents/MacOS/thoughts --update";
#[cfg(target_os = "linux")]
const COMMAND: &str = "thoughts --update";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
}

struct Update {
    version: Version,
    name: String,
    size: u64,
    sha256: [u8; 32],
}

fn platform(os: &str, arch: &str) -> Result<&'static str> {
    match (os, arch) {
        ("windows", "x86_64") => Ok("windows_x64_setup.exe"),
        ("linux", "x86_64") => Ok("amd64.deb"),
        ("macos", "x86_64") => Ok("macos_x64.dmg"),
        ("macos", "aarch64") => Ok("macos_arm64.dmg"),
        _ => Err("No installer is available for this platform".into()),
    }
}

fn select(release: Release, current: &str, suffix: &str) -> Result<Option<Update>> {
    if release.draft || release.prerelease {
        return Ok(None);
    }
    let version = Version::parse(
        release
            .tag_name
            .strip_prefix('v')
            .ok_or("Invalid release tag")?,
    )?;
    if !version.pre.is_empty() || !version.build.is_empty() || version <= Version::parse(current)? {
        return Ok(None);
    }
    let name = format!("thoughts_{version}_{suffix}");
    let asset = release
        .assets
        .into_iter()
        .find(|a| a.name == name)
        .ok_or_else(|| format!("Missing GitHub release asset: {name}"))?;
    if !(1..=MAX_SIZE).contains(&asset.size) {
        return Err("Invalid installer size".into());
    }
    let digest = asset
        .digest
        .as_deref()
        .and_then(|s| s.strip_prefix("sha256:"))
        .ok_or("Release has no SHA-256 digest")?;
    let mut sha256 = [0; 32];
    hex::decode_to_slice(digest, &mut sha256)?;
    Ok(Some(Update {
        version,
        name,
        size: asset.size,
        sha256,
    }))
}

fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .https_only(true)
        .user_agent(concat!("Thoughts/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(6))
        .build()?)
}

async fn latest(client: &reqwest::Client) -> Result<Option<Update>> {
    let suffix = platform(std::env::consts::OS, std::env::consts::ARCH)?;
    let release = client
        .get(LATEST)
        .timeout(Duration::from_secs(12))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    select(release, CURRENT, suffix)
}

// Coalesce the server startup check and initial UI request. A later desktop
// launch can check again even when attached to a long-running background service.
type LastCheck = Option<(Instant, Option<Version>)>;
#[derive(Clone, Default)]
pub struct Checks(Arc<Mutex<LastCheck>>);

impl Checks {
    pub fn start() -> Self {
        let checks = Self::default();
        let startup = checks.clone();
        tokio::spawn(async move {
            if let Some(version) = startup.check().await {
                eprintln!("Thoughts v{version} is available. Run {COMMAND}");
            }
        });
        checks
    }

    async fn check(&self) -> Option<Version> {
        let mut cached = self.0.lock().await;
        if let Some((when, result)) = &*cached
            && when.elapsed() < Duration::from_secs(30)
        {
            return result.clone();
        }
        let result = latest(&client().ok()?)
            .await
            .ok()
            .flatten()
            .map(|u| u.version);
        *cached = Some((Instant::now(), result.clone()));
        result
    }
}

// This endpoint only returns version information. Installation requires the CLI.
pub async fn notice(Extension(checks): Extension<Checks>) -> crate::Reply {
    let available = checks.check().await.map(|v| v.to_string());
    crate::ok(
        json!({
            "current": CURRENT, "available": available, "command": COMMAND,
            "shell": if cfg!(windows) { "PowerShell" } else { "Terminal" }
        }),
        "Ok",
    )
}

async fn download(response: reqwest::Response, update: &Update, path: &Path) -> Result<()> {
    let mut response = response.error_for_status()?;
    let mut file = std::fs::File::create_new(path)?;
    let mut hash = Sha256::new();
    let mut size = 0;
    while let Some(chunk) = response.chunk().await? {
        size += chunk.len() as u64;
        if size > update.size {
            return Err("Download exceeds the published size".into());
        }
        hash.update(&chunk);
        file.write_all(&chunk)?;
    }
    if size != update.size || hash.finalize()[..] != update.sha256 {
        return Err("Installer verification failed. Nothing was installed.".into());
    }
    file.sync_all()?;
    Ok(())
}

fn install(path: &Path) -> Result<()> {
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut cmd = Command::new("sudo");
        cmd.args(["apt", "install"]).arg(path);
        cmd
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        println!("Drag Thoughts into Applications and confirm replacement.");
        let mut cmd = Command::new("/usr/bin/open");
        cmd.arg(path);
        cmd
    };
    #[cfg(windows)]
    let mut command = {
        // Let Windows present the UAC prompt. Keep paths out of PowerShell source.
        let mut cmd = Command::new("powershell.exe");
        cmd.env("THOUGHTS_SETUP", path)
            .args(["-NoProfile", "-NonInteractive", "-Command",
                "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:THOUGHTS_SETUP -Verb RunAs"]);
        cmd
    };
    if !command.status()?.success() {
        return Err("Update was cancelled or the installer failed".into());
    }
    Ok(())
}

pub async fn run() -> Result<()> {
    println!("Checking GitHub for updates to Thoughts v{CURRENT}...");
    let client = client()?;
    let Some(update) = latest(&client).await? else {
        println!("Thoughts is up to date.");
        return Ok(());
    };
    println!("Downloading {}...", update.name);
    let url = format!("{DOWNLOADS}/v{}/{}", update.version, update.name);
    let response = client
        .get(url)
        .timeout(Duration::from_secs(300))
        .send()
        .await?;
    let dir = std::env::temp_dir().join(format!("thoughts-update-{}", uuid::Uuid::new_v4()));
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&dir)?;
    let path = dir.join(&update.name);
    let result = download(response, &update, &path)
        .await
        .map(|()| {
            println!(
                "Verified {}. Close Thoughts and stop any running service before installing.",
                path.display()
            );
        })
        .and_then(|()| install(&path));
    // Finder and Windows setup keep using the file after the launcher returns.
    if result.is_err() || cfg!(target_os = "linux") {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_dir(dir);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use clap::Parser;

    fn release() -> Release {
        Release {
            tag_name: "v0.10.0".into(),
            draft: false,
            prerelease: false,
            assets: vec![Asset {
                name: "thoughts_0.10.0_amd64.deb".into(),
                size: 3,
                digest: Some(format!("sha256:{}", hex::encode(Sha256::digest(b"abc")))),
            }],
        }
    }

    #[test]
    fn update_is_standalone() {
        use crate::config::Args;
        assert!(
            Args::try_parse_from(["thoughts", "--update"])
                .unwrap()
                .update
        );
        for other in ["--start", "--install", "--allow-registration", "--server"] {
            assert!(Args::try_parse_from(["thoughts", "--update", other]).is_err());
        }
    }

    #[test]
    fn matches_published_platforms_and_only_newer_stable_versions() {
        assert_eq!(platform("linux", "x86_64").unwrap(), "amd64.deb");
        assert_eq!(
            platform("windows", "x86_64").unwrap(),
            "windows_x64_setup.exe"
        );
        assert_eq!(platform("macos", "x86_64").unwrap(), "macos_x64.dmg");
        assert_eq!(platform("macos", "aarch64").unwrap(), "macos_arm64.dmg");
        assert!(platform("linux", "aarch64").is_err());
        let check = |r: Release, v: &str| select(r, v, "amd64.deb");
        assert!(check(release(), "0.9.9").unwrap().is_some());
        assert!(check(release(), "0.10.0").unwrap().is_none());
        assert!(check(release(), "1.0.0").unwrap().is_none());
        assert!(
            check(
                Release {
                    draft: true,
                    ..release()
                },
                "0.9.9"
            )
            .unwrap()
            .is_none()
        );
        assert!(
            check(
                Release {
                    prerelease: true,
                    ..release()
                },
                "0.9.9"
            )
            .unwrap()
            .is_none()
        );
        assert!(select(release(), "0.9.9", "macos_x64.dmg").is_err());
        let mut invalid = release();
        invalid.assets[0].digest = None;
        assert!(check(invalid, "0.9.9").is_err());
    }

    #[tokio::test]
    async fn rejects_bad_or_partial_downloads_before_launch() {
        let update = select(release(), "0.9.9", "amd64.deb").unwrap().unwrap();
        for bytes in ["abc", "abd", "ab", "abcd"] {
            let path = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
            let body = axum::http::Response::new(bytes);
            let result = download(body.into(), &update, &path).await;
            assert_eq!(result.is_ok(), bytes == "abc");
            std::fs::remove_file(path).unwrap();
        }
    }
}
