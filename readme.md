# Thoughts

Thoughts is a desktop SQL client for PostgreSQL, MySQL, and SQLite.

## Download and run

Open [Releases](https://github.com/mikemasam/thoughts/releases) and find the latest release. Under **Assets**, download the file for your platform.

### Windows (64-bit)

Download the file ending in `_windows_x64_setup.exe`. Run the installer and approve the administrator prompt. Open **Thoughts** from the Start menu or desktop.

### macOS

Choose **Apple menu → About This Mac** to check which download you need.

- **Apple silicon** (M-series chip) — `_macos_arm64.dmg`
- **Intel** — `_macos_x64.dmg`

Open the disk image, drag **Thoughts** into **Applications**, then eject the disk image. Open **Thoughts** from **Applications**.

### Ubuntu or Debian (64-bit x86)

Download the file ending in `_amd64.deb`. Open a terminal in the download folder and run these commands, replacing `0.1.1` with the version you downloaded.

```sh
sudo apt install ./thoughts_0.1.1_amd64.deb
thoughts
```

After installation, you can also open **Thoughts** from the applications menu.
