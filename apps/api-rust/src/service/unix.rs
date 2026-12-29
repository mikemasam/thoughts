#[cfg(target_os = "macos")]
use service_manager::LaunchdServiceManager as Manager;
#[cfg(target_os = "linux")]
use service_manager::SystemdServiceManager as Manager;
use service_manager::{
    ServiceInstallCtx, ServiceLabel, ServiceManager, ServiceStartCtx, ServiceStatus,
    ServiceStopCtx, ServiceUninstallCtx,
};
use std::{fs, io, path::Path, process::Command};

const LABEL: &str = "com.masam.thoughts-rust";

pub(super) fn manage(action: &str) -> io::Result<()> {
    let label: ServiceLabel = LABEL.parse()?;
    if action == "logs" {
        return logs(&label);
    }
    let manager = Manager::user();
    let state = status(&manager, &label)?;
    let missing = state == ServiceStatus::NotInstalled;
    let running = state == ServiceStatus::Running;
    match action {
        "status" => {
            let description = match state {
                ServiceStatus::NotInstalled => "not installed",
                ServiceStatus::Running => "running",
                ServiceStatus::Stopped(_) => "stopped",
            };
            println!("Thoughts service is {description}.");
        }
        "install" => {
            install(&manager, label)?;
            println!("Thoughts service installed.");
        }
        "start" | "restart" => {
            if missing {
                install(&manager, label.clone())?;
            }
            if running && action == "restart" {
                stop(&manager, &label)?;
            }
            // RunAtLoad already starts a new launch agent during installation.
            if !(missing && cfg!(target_os = "macos")) && (!running || action == "restart") {
                manager.start(ServiceStartCtx { label })?;
            }
            println!("Thoughts service started.");
        }
        "stop" | "uninstall" => {
            if missing {
                #[cfg(target_os = "macos")]
                if action == "uninstall" && agent_path()?.try_exists()? {
                    // An unloaded LaunchAgent still runs at the next login.
                    fs::remove_file(agent_path()?)?;
                    println!("Thoughts service uninstalled.");
                    return Ok(());
                }
                println!("Thoughts service is not installed.");
                return Ok(());
            }
            // Stop pending systemd restart jobs as well as running processes.
            if running || cfg!(target_os = "linux") {
                stop(&manager, &label)?;
            }
            if action == "uninstall" {
                manager.uninstall(ServiceUninstallCtx { label })?;
                #[cfg(target_os = "macos")]
                if agent_path()?.try_exists()? {
                    return Err(io::Error::other(
                        "Could not remove the Thoughts LaunchAgent",
                    ));
                }
                #[cfg(target_os = "linux")]
                run(Command::new("systemctl").args(["--user", "daemon-reload"]))?;
                println!("Thoughts service uninstalled.");
            } else {
                println!("Thoughts service stopped.");
            }
        }
        _ => {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Unknown service action",
            ));
        }
    }
    Ok(())
}

fn stop(manager: &Manager, label: &ServiceLabel) -> io::Result<()> {
    manager.stop(ServiceStopCtx {
        label: label.clone(),
    })?;
    // launchctl stop returns before the old process has released the server port.
    #[cfg(target_os = "macos")]
    {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        while status(manager, label)? == ServiceStatus::Running {
            if std::time::Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "Thoughts service did not stop",
                ));
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    }
    Ok(())
}

fn install(manager: &Manager, label: ServiceLabel) -> io::Result<()> {
    let program = std::env::current_exe()?;
    let directory = crate::import::installed_directory()
        .ok_or_else(|| io::Error::other("Cannot locate the Thoughts data directory"))?;
    fs::create_dir_all(&directory)?;
    manager.install(ServiceInstallCtx {
        label,
        contents: Some(definition(&program, &directory)?),
        program,
        args: vec!["--server".into(), "--managed-server".into()],
        working_directory: Some(directory),
        environment: None,
        username: None,
        autostart: true,
        restart_policy: Default::default(),
    })
}

fn path_text(path: &Path) -> io::Result<&str> {
    path.to_str()
        .filter(|s| !s.chars().any(char::is_control))
        .ok_or_else(|| io::Error::other("Service paths must be UTF-8 without control characters"))
}

fn run(command: &mut Command) -> io::Result<()> {
    let status = command.status()?;
    if !status.success() {
        return Err(io::Error::other(format!(
            "{:?} failed with {status}",
            command.get_program()
        )));
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn status(manager: &Manager, label: &ServiceLabel) -> io::Result<ServiceStatus> {
    manager.status(service_manager::ServiceStatusCtx {
        label: label.clone(),
    })
}

#[cfg(target_os = "linux")]
fn definition(program: &Path, directory: &Path) -> io::Result<String> {
    // The default template does not quote executable paths containing spaces.
    let executable = path_text(program)?
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('%', "%%");
    let directory = path_text(directory)?.replace('%', "%%");
    Ok(format!(
        r#"[Unit]
Description=Thoughts server

[Service]
WorkingDirectory={directory}
ExecStart="{executable}" --server --managed-server
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=default.target
"#
    ))
}

#[cfg(target_os = "linux")]
fn logs(label: &ServiceLabel) -> io::Result<()> {
    run(Command::new("journalctl")
        .args(["--user", "-u"])
        .arg(format!("{}.service", label.to_script_name()))
        .args(["-n", "100", "--no-pager"]))
}

#[cfg(target_os = "macos")]
fn home() -> io::Result<std::path::PathBuf> {
    std::env::home_dir().ok_or_else(|| io::Error::other("Cannot locate the home directory"))
}

#[cfg(target_os = "macos")]
fn agent_path() -> io::Result<std::path::PathBuf> {
    Ok(home()?
        .join("Library/LaunchAgents")
        .join(format!("{LABEL}.plist")))
}

#[cfg(target_os = "macos")]
fn status(_: &Manager, _: &ServiceLabel) -> io::Result<ServiceStatus> {
    // launchctl list uses the caller's domain and reports PID, last exit code and label.
    let output = Command::new("launchctl").arg("list").output()?;
    if !output.status.success() {
        return Err(io::Error::other(
            String::from_utf8_lossy(&output.stderr).into_owned(),
        ));
    }
    for row in String::from_utf8_lossy(&output.stdout).lines() {
        let mut fields = row.split_whitespace();
        let pid = fields.next();
        if fields.nth(1) == Some(LABEL) {
            return Ok(if pid == Some("-") {
                ServiceStatus::Stopped(None)
            } else {
                ServiceStatus::Running
            });
        }
    }
    Ok(ServiceStatus::NotInstalled)
}

#[cfg(target_os = "macos")]
fn log_path() -> io::Result<std::path::PathBuf> {
    Ok(home()?.join("Library/Logs").join(format!("{LABEL}.log")))
}

#[cfg(target_os = "macos")]
fn definition(program: &Path, directory: &Path) -> io::Result<String> {
    use std::os::unix::fs::OpenOptionsExt;
    fn xml(path: &Path) -> io::Result<String> {
        Ok(path_text(path)?
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;"))
    }
    let log = log_path()?;
    fs::create_dir_all(home()?.join("Library/Logs"))?;
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(&log)?;
    let log = xml(&log)?;
    let executable = xml(program)?;
    let directory = xml(directory)?;
    // Run at login without KeepAlive so a manual stop remains effective.
    Ok(format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>{LABEL}</string>
<key>ProgramArguments</key><array>
<string>{executable}</string><string>--server</string><string>--managed-server</string>
</array>
<key>WorkingDirectory</key><string>{directory}</string>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>{log}</string>
<key>StandardErrorPath</key><string>{log}</string>
</dict></plist>
"#
    ))
}

#[cfg(target_os = "macos")]
fn logs(_: &ServiceLabel) -> io::Result<()> {
    run(Command::new("tail").args(["-n", "100"]).arg(log_path()?))
}
