//! The SCM runs the server as its own restricted virtual account. The installer
//! supplies absolute paths because the service has a different profile and cwd.
use crate::config::Args;
use clap::Parser;
use std::{
    env,
    ffi::{OsStr, OsString},
    fs,
    io::{self, Read, Seek, SeekFrom, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Command,
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, Instant, SystemTime},
};
use windows_service::{
    define_windows_service,
    service::{
        Service, ServiceAccess, ServiceControl, ServiceControlAccept, ServiceErrorControl,
        ServiceExitCode, ServiceInfo, ServiceSidType, ServiceStartType, ServiceState,
        ServiceStatus, ServiceType,
    },
    service_control_handler::{self, ServiceControlHandlerResult, ServiceStatusHandle},
    service_dispatcher,
    service_manager::{ServiceManager, ServiceManagerAccess},
};

const NAME: &str = "Thoughts";
const ACCOUNT: &str = r"NT SERVICE\Thoughts";
const WAIT: Duration = Duration::from_secs(60);
const NOT_INSTALLED: i32 = 1060; // ERROR_SERVICE_DOES_NOT_EXIST

fn scm_error(err: windows_service::Error) -> io::Error {
    match err {
        windows_service::Error::Winapi(e) if e.kind() == io::ErrorKind::PermissionDenied => {
            io::Error::new(
                e.kind(),
                format!("{e}. Run this command as an administrator."),
            )
        }
        windows_service::Error::Winapi(e) => e,
        other => io::Error::other(other),
    }
}

fn system_tool(name: &str) -> io::Result<Command> {
    let root = env::var_os("SystemRoot").ok_or_else(|| io::Error::other("Missing SystemRoot"))?;
    Ok(Command::new(
        PathBuf::from(root).join("System32").join(name),
    ))
}

fn checked(command: &mut Command) -> io::Result<()> {
    let output = command.output()?;
    if output.status.success() {
        return Ok(());
    }
    Err(io::Error::other(format!(
        "{} failed ({}): {} {}",
        command.get_program().to_string_lossy(),
        output.status,
        String::from_utf8_lossy(&output.stdout).trim(),
        String::from_utf8_lossy(&output.stderr).trim()
    )))
}

fn directory() -> io::Result<PathBuf> {
    crate::import::installed_directory()
        .filter(|p| p.is_absolute())
        .ok_or_else(|| io::Error::other("Cannot locate the Thoughts data directory"))
}

fn set_access(dir: &Path, grant: bool) -> io::Result<()> {
    // Never follow a junction into another directory from an elevated installer.
    for path in dir.ancestors() {
        if fs::symlink_metadata(path)?.file_attributes() & 0x400 != 0 {
            return Err(io::Error::other(
                "Service data directory contains a reparse point",
            ));
        }
    }
    let mut acl = system_tool("icacls.exe")?;
    acl.arg(dir).arg("/L");
    if grant {
        // SQLite creates journal files next to the database. Limit inheritance to
        // immediate files in the Thoughts directory, never recurse into subfolders.
        acl.arg("/grant:r").arg(format!("{ACCOUNT}:(OI)(NP)(M)"));
    } else {
        acl.args(["/remove:g", ACCOUNT]);
    }
    checked(&mut acl)
}

fn install(access: ServiceAccess) -> io::Result<Service> {
    let exe = env::current_exe()?;
    let target = exe.canonicalize()?;
    let protected = ["ProgramFiles", "ProgramFiles(x86)"]
        .into_iter()
        .filter_map(env::var_os)
        .filter(|root| exe.starts_with(root))
        .filter_map(|p| fs::canonicalize(p).ok())
        .any(|root| target.starts_with(root));
    if !protected {
        return Err(io::Error::other(
            r"Install Thoughts in an administrator-controlled directory under Program Files before registering the Windows service.",
        ));
    }

    let manager = ServiceManager::local_computer(
        None::<&str>,
        ServiceManagerAccess::CONNECT | ServiceManagerAccess::CREATE_SERVICE,
    )
    .map_err(scm_error)?;
    let dir = directory()?;
    fs::create_dir_all(&dir)?;
    let mut launch_arguments = vec![
        "--windows-service".into(),
        "--server".into(),
        "--managed-server".into(),
        "--database".into(),
        dir.join("thoughts-rust.db").into_os_string(),
    ];
    if let Some(config) = ["config.yaml", "config.yml"]
        .into_iter()
        .map(|name| dir.join(name))
        .find(|p| p.is_file())
    {
        launch_arguments.extend(["--config".into(), config.into_os_string()]);
    }
    let previous = dir.join("thoughts.db");
    if previous.is_file() {
        launch_arguments.extend(["--import-js".into(), previous.into_os_string()]);
    } else {
        launch_arguments.push("--no-import".into());
    }
    let info = ServiceInfo {
        name: NAME.into(),
        display_name: NAME.into(),
        service_type: ServiceType::OWN_PROCESS,
        start_type: ServiceStartType::AutoStart,
        error_control: ServiceErrorControl::Normal,
        executable_path: exe,
        launch_arguments,
        dependencies: vec![],
        account_name: Some(ACCOUNT.into()),
        account_password: None,
    };
    let service = manager
        .create_service(
            &info,
            access | ServiceAccess::CHANGE_CONFIG | ServiceAccess::DELETE,
        )
        .map_err(scm_error)?;
    let configure = || {
        service
            .set_config_service_sid_info(ServiceSidType::Restricted)
            .map_err(scm_error)?;
        checked(system_tool("sc.exe")?.args(["privs", NAME, "SeChangeNotifyPrivilege"]))?;
        set_access(&dir, true)
    };
    if let Err(err) = configure() {
        let _ = service.delete();
        return Err(err);
    }
    Ok(service)
}

fn wait(service: &Service, target: ServiceState) -> io::Result<()> {
    let deadline = Instant::now() + WAIT;
    loop {
        let state = service.query_status().map_err(scm_error)?;
        if state.current_state == target {
            return Ok(());
        }
        if state.current_state == ServiceState::Stopped {
            return Err(io::Error::other(format!(
                "Thoughts stopped during startup ({:?}). Check --logs.",
                state.exit_code
            )));
        }
        if Instant::now() >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                format!("Timed out waiting for Thoughts to reach {target:?}"),
            ));
        }
        thread::sleep(Duration::from_millis(200));
    }
}

fn stop(service: &Service) -> io::Result<()> {
    match service.query_status().map_err(scm_error)?.current_state {
        ServiceState::Stopped => return Ok(()),
        ServiceState::StopPending => return wait(service, ServiceState::Stopped),
        ServiceState::StartPending => wait(service, ServiceState::Running)?,
        _ => {}
    }
    service.stop().map_err(scm_error)?;
    wait(service, ServiceState::Stopped)
}

pub(super) fn manage(action: &str) -> io::Result<()> {
    if action == "logs" {
        let mut file = fs::File::open(directory()?.join("service.log"))?;
        let offset = file.metadata()?.len().saturating_sub(65536);
        file.seek(SeekFrom::Start(offset))?;
        let mut bytes = Vec::new();
        file.take(65536).read_to_end(&mut bytes)?;
        print!("{}", String::from_utf8_lossy(&bytes));
        return Ok(());
    }
    let mut access = ServiceAccess::QUERY_STATUS | ServiceAccess::QUERY_CONFIG;
    if matches!(action, "start" | "restart") {
        access |= ServiceAccess::START;
    }
    if matches!(action, "stop" | "restart" | "uninstall") {
        access |= ServiceAccess::STOP;
    }
    if action == "uninstall" {
        access |= ServiceAccess::DELETE;
    }
    let manager = ServiceManager::local_computer(None::<&str>, ServiceManagerAccess::CONNECT)
        .map_err(scm_error)?;
    let service = match manager.open_service(NAME, access) {
        Ok(service) => {
            let config = service.query_config().map_err(scm_error)?;
            if !config
                .account_name
                .as_deref()
                .is_some_and(|n| n.eq_ignore_ascii_case(OsStr::new(ACCOUNT)))
                || !config
                    .executable_path
                    .to_string_lossy()
                    .contains("--windows-service")
            {
                return Err(io::Error::other(
                    "Another service already uses the name Thoughts",
                ));
            }
            service
        }
        Err(windows_service::Error::Winapi(e)) if e.raw_os_error() == Some(NOT_INSTALLED) => {
            match action {
                "install" => install(access)?,
                "start" | "restart" => {
                    return Err(io::Error::new(
                        io::ErrorKind::NotFound,
                        "Thoughts service is not installed. Run thoughts --install as administrator first.",
                    ));
                }
                _ => {
                    println!("Thoughts service is not installed.");
                    return Ok(());
                }
            }
        }
        Err(e) => return Err(scm_error(e)),
    };
    match action {
        "status" => println!(
            "Thoughts service is {:?}.",
            service.query_status().map_err(scm_error)?.current_state
        ),
        "install" => println!("Thoughts service installed."),
        "start" | "restart" => {
            if action == "restart" {
                stop(&service)?;
            }
            if service.query_status().map_err(scm_error)?.current_state == ServiceState::Stopped {
                service.start::<&str>(&[]).map_err(scm_error)?;
            }
            wait(&service, ServiceState::Running)?;
            println!("Thoughts service started.");
        }
        "stop" | "uninstall" => {
            stop(&service)?;
            if action == "uninstall" {
                let dir = directory()?;
                let config = service.query_config().map_err(scm_error)?;
                if dir.is_dir()
                    && config
                        .executable_path
                        .to_string_lossy()
                        .contains(dir.join("thoughts-rust.db").to_string_lossy().as_ref())
                {
                    set_access(&dir, false)?;
                }
                service.delete().map_err(scm_error)?;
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

static STATUS: OnceLock<ServiceStatusHandle> = OnceLock::new();
static FAILURE: Mutex<Option<io::Error>> = Mutex::new(None);

fn report(state: ServiceState, code: ServiceExitCode) -> io::Result<()> {
    let pending = matches!(
        state,
        ServiceState::StartPending | ServiceState::StopPending
    );
    STATUS
        .get()
        .ok_or_else(|| io::Error::other("Missing service status handle"))?
        .set_service_status(ServiceStatus {
            service_type: ServiceType::OWN_PROCESS,
            current_state: state,
            controls_accepted: if state == ServiceState::Running {
                ServiceControlAccept::STOP | ServiceControlAccept::SHUTDOWN
            } else {
                ServiceControlAccept::empty()
            },
            exit_code: code,
            checkpoint: u32::from(pending),
            wait_hint: if pending { WAIT } else { Duration::ZERO },
            process_id: None,
        })
        .map_err(scm_error)
}

pub(crate) fn ready() -> io::Result<()> {
    report(ServiceState::Running, ServiceExitCode::NO_ERROR)
}

fn run(args: Args) -> io::Result<()> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut shutdown = Some(tx);
    let handle = service_control_handler::register(NAME, move |event| {
        match event {
            ServiceControl::Stop | ServiceControl::Shutdown => {
                if let Some(tx) = shutdown.take() {
                    if let Err(err) = report(ServiceState::StopPending, ServiceExitCode::NO_ERROR) {
                        eprintln!("Cannot report Thoughts shutdown: {err}");
                    }
                    let _ = tx.send(());
                }
            }
            ServiceControl::Interrogate => {}
            _ => return ServiceControlHandlerResult::NotImplemented,
        }
        ServiceControlHandlerResult::NoError
    })
    .map_err(scm_error)?;
    STATUS
        .set(handle)
        .map_err(|_| io::Error::other("Service already registered"))?;
    report(ServiceState::StartPending, ServiceExitCode::NO_ERROR)?;
    crate::run_service(args, rx)
}

fn log(path: &Path, message: &str) {
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{:?} {message}", SystemTime::now());
    }
}

define_windows_service!(service_entry, service_main);

fn service_main(_: Vec<OsString>) {
    // SCM launch arguments belong to the process command line, not the optional
    // transient arguments supplied to StartService.
    let args = Args::parse();
    let Some(dir) = args
        .database
        .as_deref()
        .filter(|p| p.is_absolute())
        .and_then(Path::parent)
    else {
        let err = io::Error::new(
            io::ErrorKind::InvalidInput,
            "The Windows service requires an absolute --database path",
        );
        eprintln!("Thoughts service failed: {err}");
        *FAILURE.lock().unwrap() = Some(err);
        return;
    };
    let path = dir.join("service.log");
    log(&path, "Starting Thoughts");
    let result = run(args);
    let code = match result {
        Ok(()) => {
            log(&path, "Stopped Thoughts");
            ServiceExitCode::NO_ERROR
        }
        Err(err) => {
            eprintln!("Thoughts service failed: {err}");
            log(&path, &format!("Thoughts service failed: {err}"));
            *FAILURE.lock().unwrap() = Some(err);
            ServiceExitCode::ServiceSpecific(1)
        }
    };
    if let Err(err) = report(ServiceState::Stopped, code) {
        eprintln!("Cannot report Thoughts stopped: {err}");
        FAILURE.lock().unwrap().get_or_insert(err);
    }
}

pub(crate) fn dispatch() -> io::Result<()> {
    service_dispatcher::start(NAME, service_entry).map_err(scm_error)?;
    FAILURE.lock().unwrap().take().map_or(Ok(()), Err)
}
