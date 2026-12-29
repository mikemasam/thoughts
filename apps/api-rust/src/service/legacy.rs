//! Retire only the per-user files written by apps/api-js/service.
use std::io;

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub(super) fn remove() -> io::Result<()> {
    Ok(())
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::{fs, path::Path, process::Command};

#[cfg(target_os = "linux")]
const FILE: &str = ".config/systemd/user/thoughts.service";
#[cfg(target_os = "macos")]
const FILE: &str = "Library/LaunchAgents/com.thoughts.plist";

#[cfg(any(target_os = "linux", target_os = "macos"))]
pub(super) fn remove() -> io::Result<()> {
    let Some(home) = std::env::home_dir().filter(|p| p.is_absolute()) else {
        return Ok(());
    };
    let file = home.join(FILE);
    let Some(content) = read(&home, &file)? else {
        return Ok(());
    };
    #[cfg(target_os = "linux")]
    let program = systemd_program(&content, &home);
    #[cfg(target_os = "macos")]
    let program = launchd_program(&content, &home);
    let Some(program) = program else {
        return Ok(());
    };
    if !unload(&file, &program)? || read(&home, &file)?.as_ref() != Some(&content) {
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    unlink_enablement(&file)?;
    fs::remove_file(file)?;
    #[cfg(target_os = "linux")]
    checked("systemctl", &["--user", "daemon-reload"])?;
    Ok(())
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn read(home: &Path, file: &Path) -> io::Result<Option<String>> {
    for path in file.ancestors().take_while(|p| *p != home) {
        let meta = match fs::symlink_metadata(path) {
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
            result => result?,
        };
        if meta.is_symlink() || (path == file && (!meta.is_file() || meta.len() > 16384)) {
            return Ok(None);
        }
    }
    Ok(String::from_utf8(fs::read(file)?).ok())
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn checked(command: &str, args: &[&str]) -> io::Result<String> {
    let out = Command::new(command).args(args).output()?;
    if !out.status.success() {
        return Err(io::Error::other(format!(
            "{command}: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        )));
    }
    String::from_utf8(out.stdout).map_err(io::Error::other)
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn valid(hash: &str, program: &str) -> bool {
    // X-Hash includes the old binary digest, so it cannot be recomputed after an upgrade.
    hash.len() == 12
        && hash
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        && program.starts_with('/')
        && !program.contains(['\r', '\n'])
        && program
            .rsplit('/')
            .next()
            .is_some_and(|name| name.starts_with("thoughts"))
}

#[cfg(any(target_os = "linux", all(test, target_os = "macos")))]
fn systemd_program(content: &str, home: &Path) -> Option<String> {
    let (hash, tail) = content
        .strip_prefix("[Unit]\nDescription=Thoughts\nX-Hash=")?
        .split_once("\nAfter=network.target\n\n[Service]\nExecStart=")?;
    let program = tail.strip_suffix(&format!(
        " --server\nWorkingDirectory={}\nRestart=on-failure\n\n[Install]\nWantedBy=default.target\n",home.to_str()?
    ))?;
    (valid(hash, program) && !program.contains(char::is_whitespace)).then(|| program.to_owned())
}

#[cfg(target_os = "linux")]
fn matches_unit(info: &str, file: &Path, program: &str) -> bool {
    let property = |name: &str| info.lines().find_map(|line| line.strip_prefix(name));
    let exec = format!("{{ path={program} ; argv[]={program} --server ; ");
    property("Id=") == Some("thoughts.service")
        && property("FragmentPath=") == file.to_str()
        && property("DropInPaths=") == Some("")
        && property("MainPID=")
            .and_then(|p| p.parse::<u32>().ok())
            .is_some_and(|pid| pid != std::process::id())
        && property("ExecStart=").is_some_and(|value| value.starts_with(&exec))
}

#[cfg(target_os = "linux")]
fn unload(file: &Path, program: &str) -> io::Result<bool> {
    // A replacement binary can itself have been launched by the old service.
    if fs::read_to_string("/proc/self/cgroup")?
        .lines()
        .any(|line| line.split('/').any(|name| name == "thoughts.service"))
    {
        return Ok(false);
    }
    let info = checked(
        "systemctl",
        &[
            "--user",
            "show",
            "--all",
            "--property=Id,FragmentPath,MainPID,DropInPaths,ExecStart",
            "thoughts.service",
        ],
    )?;
    if !matches_unit(&info, file, program) {
        return Ok(false);
    }
    checked("systemctl", &["--user", "stop", "thoughts.service"])?;
    Ok(true)
}

#[cfg(target_os = "linux")]
fn unlink_enablement(file: &Path) -> io::Result<()> {
    // A broad 'disable' can also remove aliases the JS installer never created.
    let Some(parent) = file.parent() else {
        return Ok(());
    };
    let dir = parent.join("default.target.wants");
    if dir.is_symlink() {
        return Ok(());
    }
    let link = dir.join("thoughts.service");
    if link.is_symlink() && link.canonicalize().ok() == Some(file.canonicalize()?) {
        fs::remove_file(link)?;
    }
    Ok(())
}

#[cfg(any(target_os = "macos", all(test, target_os = "linux")))]
fn launchd_program(content: &str, home: &Path) -> Option<String> {
    let escape = |s: &str| {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    let home = escape(home.to_str()?);
    let (hash, tail) = content.strip_prefix(concat!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n",
        "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n",
        "<!-- X-Hash="
    ))?.split_once(" -->\n<plist version=\"1.0\">\n<dict>\n    <key>Label</key>\n    <string>com.thoughts</string>\n    <key>ProgramArguments</key>\n    <array>\n        <string>")?;
    let encoded = tail.strip_suffix(&format!(
        r#"</string>
        <string>--server</string>
    </array>
    <key>WorkingDirectory</key>
    <string>{home}</string>
    <key>EnvironmentVariables</key>
    <dict>

    </dict>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>StandardOutPath</key>
    <string>{home}/Library/Logs/thoughts.out.log</string>
    <key>StandardErrorPath</key>
    <string>{home}/Library/Logs/thoughts.err.log</string>
</dict>
</plist>"#
    ))?;
    let program = encoded
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&");
    (valid(hash, &program) && escape(&program) == encoded).then_some(program)
}

#[cfg(any(target_os = "macos", all(test, target_os = "linux")))]
fn matches_agent(info: &str, file: &Path, program: &str) -> bool {
    let property = |name: &str| info.lines().find_map(|line| line.trim().strip_prefix(name));
    property("path = ") == file.to_str()
        && property("program = ") == Some(program)
        && property("pid = ").is_none_or(|pid| {
            pid.parse::<u32>()
                .is_ok_and(|pid| pid != std::process::id())
        })
}

#[cfg(target_os = "macos")]
fn unload(file: &Path, program: &str) -> io::Result<bool> {
    let uid = checked("/usr/bin/id", &["-u"])?
        .trim()
        .parse::<u32>()
        .map_err(io::Error::other)?;
    for domain in ["gui", "user"] {
        let target = format!("{domain}/{uid}/com.thoughts");
        let output = Command::new("/bin/launchctl")
            .args(["print", &target])
            .output()?;
        if !output.status.success() {
            let message = String::from_utf8_lossy(&output.stderr);
            if message.contains("Could not find service")
                || message.contains("Could not find domain")
            {
                continue;
            }
            return Err(io::Error::other(message.into_owned()));
        }
        if !matches_agent(&String::from_utf8_lossy(&output.stdout), file, program) {
            return Ok(false);
        }
        checked("/bin/launchctl", &["bootout", &target])?;
        break;
    }
    Ok(true)
}

#[cfg(all(test, any(target_os = "linux", target_os = "macos")))]
mod tests {
    use super::*;

    const UNIT: &str = "[Unit]
Description=Thoughts
X-Hash=abcd01234567
After=network.target

[Service]
ExecStart=/usr/bin/thoughts --server
WorkingDirectory=/home/alex
Restart=on-failure

[Install]
WantedBy=default.target
";

    #[test]
    fn identifies_only_the_generated_unit() {
        let home = Path::new("/home/alex");
        assert_eq!(
            systemd_program(UNIT, home).as_deref(),
            Some("/usr/bin/thoughts")
        );
        for changed in [
            UNIT.replace("abcd01234567", "123"),
            UNIT.replace("--server", "--start"),
            UNIT.replace("thoughts", "other"),
            UNIT.replace("Restart=", "Environment=custom\nRestart="),
        ] {
            assert!(systemd_program(&changed, home).is_none());
        }
        assert!(systemd_program(UNIT, Path::new("/home/other")).is_none());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn rejects_overrides_path_mismatches_and_our_own_pid() {
        let file = Path::new("/home/alex/.config/systemd/user/thoughts.service");
        let exe = "/usr/bin/thoughts";
        let info = format!(
            "Id=thoughts.service\nFragmentPath={}\nMainPID=0\nDropInPaths=\nExecStart={{ path={exe} ; argv[]={exe} --server ; ignore_errors=no ; }}",
            file.display()
        );
        assert!(matches_unit(&info, file, exe));
        assert!(!matches_unit(&info, file, "/opt/thoughts"));
        assert!(!matches_unit(&info, Path::new("/other"), exe));
        assert!(!matches_unit(
            &info.replace("DropInPaths=", "DropInPaths=/other"),
            file,
            exe
        ));
        assert!(!matches_unit(
            &info.replace("MainPID=0", &format!("MainPID={}", std::process::id())),
            file,
            exe
        ));
    }

    #[test]
    fn skips_symlinked_service_files() -> io::Result<()> {
        use std::os::unix::fs::symlink;
        let home = std::env::temp_dir().join(format!("thoughts-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&home)?;
        let original = home.join("original");
        let link = home.join("link");
        fs::write(&original, UNIT)?;
        symlink(&original, &link)?;
        assert!(read(&home, &link)?.is_none());
        assert_eq!(read(&home, &original)?.as_deref(), Some(UNIT));
        fs::remove_file(link)?;
        fs::remove_file(original)?;
        fs::remove_dir(home)
    }

    #[test]
    fn recognizes_the_legacy_agent_and_checks_its_loaded_path() {
        let home = Path::new("/Users/alex");
        let file = home.join("Library/LaunchAgents/com.thoughts.plist");
        let plist = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- X-Hash=001234abcdef -->
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.thoughts</string>
    <key>ProgramArguments</key>
    <array>
        <string>/Users/alex/A &amp; B/thoughts</string>
        <string>--server</string>
    </array>
    <key>WorkingDirectory</key>
    <string>/Users/alex</string>
    <key>EnvironmentVariables</key>
    <dict>

    </dict>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>StandardOutPath</key>
    <string>/Users/alex/Library/Logs/thoughts.out.log</string>
    <key>StandardErrorPath</key>
    <string>/Users/alex/Library/Logs/thoughts.err.log</string>
</dict>
</plist>"#;
        let program = launchd_program(plist, home).unwrap();
        assert_eq!(program, "/Users/alex/A & B/thoughts");
        assert!(launchd_program(&plist.replace("com.thoughts", "com.other"), home).is_none());
        assert!(launchd_program(&plist.replace("X-Hash=", "X-Other="), home).is_none());
        let info = format!("path = {}\nprogram = {program}", file.display());
        assert!(matches_agent(&info, &file, &program));
        assert!(!matches_agent(&info, Path::new("/other"), &program));
        assert!(!matches_agent(
            &format!("{info}\npid = {}", std::process::id()),
            &file,
            &program
        ));
    }
}
