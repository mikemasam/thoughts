#!/usr/bin/env bash
# Run from apps/api-rust after cargo build --release --locked --features desktop.
set -euo pipefail
umask 022
platform=$1
arch=$2
version=${THOUGHTS_VERSION:?Set THOUGHTS_VERSION to the compiled version}
root="$PWD"
stage="$root/target/packages"
binary="$root/target/release/thoughts-api"
mkdir -p "$stage/assets"
base="thoughts_${version}"

check_build() {
  node "$root/../../.github/scripts/check-rust.mjs" "$1" "$version"
}

case "$platform-$arch" in
  linux-x64)
    cd "$stage"
    mkdir -p deb/DEBIAN deb/usr/bin \
      deb/usr/share/applications deb/usr/share/icons/hicolor/512x512/apps debian
    app=deb/usr/bin/thoughts
    install -m755 "$binary" "$app"
    check_build "$app"
    cp "$root/icons/icon.png" deb/usr/share/icons/hicolor/512x512/apps/thoughts.png
    cat > deb/usr/share/applications/thoughts.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=Thoughts
Comment=Database Manager
Exec=/usr/bin/thoughts
Icon=thoughts
Terminal=false
Categories=Development;Database;
DESKTOP
    # Resolve the native library dependencies against the runner's package database.
    echo 'Source: thoughts' > debian/control
    dependencies=$(dpkg-shlibdeps -O -e"$app")
    [[ "$dependencies" == shlibs:Depends=?* ]]
    cat > deb/DEBIAN/control <<CONTROL
Package: thoughts
Version: $version
Architecture: amd64
Section: utils
Priority: optional
Maintainer: mikemasam <dev@masamtechnologies.com>
Depends: ${dependencies#shlibs:Depends=}
Description: Thoughts database manager
CONTROL
    dpkg-deb --root-owner-group -Zxz -z9 -Sextreme --build deb "assets/${base}_amd64.deb"
    ;;
  windows-x64)
    cd "$stage"
    cp "$binary.exe" thoughts.exe
    cp "$root/icons/icon.ico" "$root/../../.github/scripts/thoughts.nsi" .
    cp "$RUNNER_TEMP/MicrosoftEdgeWebview2Setup.exe" .
    makensis thoughts.nsi
    setup="assets/${base}_windows_x64_setup.exe"
    7z e -y -overify "$setup" thoughts.exe
    cmp thoughts.exe verify/thoughts.exe
    check_build ./verify/thoughts.exe
    ;;
  macos-arm64|macos-x64)
    identifier=$(node -p 'require("./tauri.conf.json").identifier')
    cd "$stage"
    app=Thoughts.app
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
    install -m755 "$binary" "$app/Contents/MacOS/thoughts"
    cp "$root/icons/icon.icns" "$app/Contents/Resources/icon.icns"
    cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>$identifier</string>
  <key>CFBundleName</key><string>Thoughts</string>
  <key>CFBundleExecutable</key><string>thoughts</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key><true/>
    <key>NSExceptionDomains</key>
    <dict>
      <key>127.0.0.1</key>
      <dict><key>NSExceptionAllowsInsecureHTTPLoads</key><true/></dict>
    </dict>
  </dict>
</dict></plist>
PLIST
    plutil -lint "$app/Contents/Info.plist"
    codesign --force --sign - "$app"
    codesign --verify --strict "$app"
    image="assets/${base}_macos_${arch}.dmg"
    folder=$(mktemp -d "$stage/dmg.XXXXXX")
    mv "$app" "$folder/"
    ln -s /Applications "$folder/Applications"
    hdiutil create -ov -volname Thoughts -fs HFS+ -srcfolder "$folder" \
      -format UDZO -imagekey zlib-level=9 "$image"
    hdiutil verify "$image"
    mount=$(mktemp -d "$stage/mount.XXXXXX")
    hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
    trap 'hdiutil detach "$mount"' EXIT
    test "$(readlink "$mount/Applications")" = /Applications
    codesign --verify --strict "$mount/$app"
    check_build "$mount/$app/Contents/MacOS/thoughts"
    ;;
  *)
    echo "Unsupported package target: $platform-$arch" >&2
    exit 1
    ;;
esac
