use clap::Parser;
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};

#[derive(Parser)]
#[command(version, about = "Thoughts database manager")]
#[command(group(clap::ArgGroup::new("service")
    .args(["install", "start", "stop", "restart", "status", "logs", "uninstall"])
    .conflicts_with_all(["server", "database", "config", "port", "allow_registration", "import_js", "no_import"])))]
pub struct Args {
    /// Download, verify and launch the latest stable Thoughts installer from GitHub.
    #[arg(long, exclusive = true)]
    pub update: bool,
    /// Run the HTTP server in the foreground without a desktop window.
    #[arg(long, alias = "serve")]
    pub server: bool,
    /// Register the background service.
    #[arg(long)]
    pub install: bool,
    /// Start the background service. Windows requires --install first.
    #[arg(long)]
    pub start: bool,
    /// Stop the background service.
    #[arg(long)]
    pub stop: bool,
    /// Restart the background service. Windows requires --install first.
    #[arg(long)]
    pub restart: bool,
    /// Show background service status.
    #[arg(long)]
    pub status: bool,
    /// Print recent background service logs.
    #[arg(long)]
    pub logs: bool,
    /// Remove the service without deleting application data.
    #[arg(long)]
    pub uninstall: bool,
    #[arg(long, hide = true, requires = "server")]
    pub managed_server: bool,
    #[cfg(windows)]
    #[arg(long, hide = true, conflicts_with = "service")]
    pub windows_service: bool,
    #[arg(long, default_value_t = if cfg!(feature = "desktop") { 5656 } else { 5626 })]
    pub port: u16,
    #[arg(long)]
    pub database: Option<PathBuf>,
    #[arg(long)]
    pub config: Option<PathBuf>,
    /// Permit one registration on this startup even when an account already exists.
    #[arg(long)]
    pub allow_registration: bool,
    /// Read a specific JS database on first startup instead of auto-detecting it.
    #[arg(long, conflicts_with = "no_import")]
    pub import_js: Option<PathBuf>,
    /// Skip the JS import for this startup.
    #[arg(long)]
    pub no_import: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Config {
    pub appname: String,
    #[serde(skip)]
    pub import_source: Option<PathBuf>,
    #[serde(skip)]
    pub allow_registration: bool,
    pub auth: Auth,
    #[serde(skip_serializing)]
    pub ai: Ai,
}

#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct Ai {
    pub vercel: Gateway,
}

#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct Gateway {
    pub api_key: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Auth {
    pub login: bool,
    pub create_account: bool,
}

impl Default for Auth {
    fn default() -> Self {
        Self {
            login: true,
            create_account: true,
        }
    }
}

impl Default for Config {
    fn default() -> Self {
        Self {
            appname: "Thoughts".into(),
            import_source: None,
            allow_registration: false,
            auth: Auth::default(),
            ai: Ai::default(),
        }
    }
}

impl Config {
    pub fn load(path: Option<PathBuf>) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        match path {
            Some(path) => Ok(serde_yaml_ng::from_str(&fs::read_to_string(path)?)?),
            None => Ok(Self::default()),
        }
    }
}
