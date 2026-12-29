#![cfg(target_os = "linux")]

use std::{
    fs, io,
    os::unix::fs::{PermissionsExt, symlink},
    process::Command,
};

#[test]
fn replaces_the_js_registration_and_keeps_user_data() -> io::Result<()> {
    let home = std::env::temp_dir().join(format!("thoughts-service-{}", uuid::Uuid::new_v4()));
    let config = home.join(".config");
    let dir = config.join("systemd/user");
    let old = dir.join("thoughts.service");
    let enabled = dir.join("default.target.wants/thoughts.service");
    let new = dir.join("masam-thoughts-rust.service");
    let data = config.join("thoughts/thoughts.db");
    fs::create_dir_all(enabled.parent().unwrap())?;
    fs::create_dir_all(data.parent().unwrap())?;
    fs::write(&data, "unchanged")?;
    fs::write(
        &old,
        format!(
            "[Unit]
Description=Thoughts
X-Hash=abcd01234567
After=network.target

[Service]
ExecStart=/usr/bin/thoughts --server
WorkingDirectory={}
Restart=on-failure

[Install]
WantedBy=default.target
",
            home.display()
        ),
    )?;
    symlink(&old, &enabled)?;

    // The child can only find this fake systemctl, even if the fixture breaks.
    let mock = home.join("systemctl");
    fs::write(
        &mock,
        r#"#!/bin/sh
[ "$1" = --user ] || exit 90
echo "$*" >> "$HOME/calls"
case "$2" in
  show)
    echo "Id=thoughts.service"
    echo "FragmentPath=$HOME/.config/systemd/user/thoughts.service"
    echo "MainPID=0"
    echo "DropInPaths="
    echo "ExecStart={ path=/usr/bin/thoughts ; argv[]=/usr/bin/thoughts --server ; ignore_errors=no ; }" ;;
  status)
    [ -f "$HOME/.config/systemd/user/masam-thoughts-rust.service" ] || exit 4
    exit 3 ;;
  stop|enable|disable|start|daemon-reload) exit 0 ;;
  *) exit 91 ;;
esac
"#,
    )?;
    fs::set_permissions(&mock, fs::Permissions::from_mode(0o700))?;
    let run = |action| -> io::Result<()> {
        let out = Command::new(env!("CARGO_BIN_EXE_thoughts-api"))
            .env_clear()
            .env("HOME", &home)
            .env("XDG_CONFIG_HOME", &config)
            .env("PATH", &home)
            .arg(action)
            .output()?;
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        Ok(())
    };
    run("--start")?;
    assert!(!old.exists() && !enabled.is_symlink());
    assert!(fs::read_to_string(&new)?.contains("--server --managed-server"));
    run("--uninstall")?;
    assert!(!new.exists());
    let calls = fs::read_to_string(home.join("calls"))?;
    assert_eq!(calls.matches("--user stop thoughts.service").count(), 1);
    assert!(calls.contains("--user start masam-thoughts-rust"));
    assert_eq!(fs::read_to_string(data)?, "unchanged");
    fs::remove_dir_all(home)
}
