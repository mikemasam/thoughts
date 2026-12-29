#!/usr/bin/env bun
// Run `bun ./build.ts --help` for usage.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

//@ts-ignore
const ROOT = import.meta.dir;
const argv = process.argv.slice(2);

if (argv.includes("--help") || argv.includes("-h")) {
  console.log(`Usage: bun ./build.ts [web|app|package] [release [deb]]

With no options, build the web frontend and backend, then package a debug binary.

  web       Rebuild only the web frontend and reuse the staged backend.
  app       Rebuild only the backend and reuse the staged web frontend.
  package   Reuse both staged builds.
  release   Clear the release directory and package a compressed release binary.
  deb       Create a Debian package on Linux x64 (automatic for npm run build:release).
  -h, --help  Show this help and exit.`);
  process.exit(0);
}

console.log(`> DIR: ${ROOT}`);

function run(cmd: string, cwd: string = ROOT) {
  console.log(`> ${cmd} (in ${cwd})`);
  const result = spawnSync(cmd, { stdio: "inherit", shell: true, cwd });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

/** rm -rf dest, then copy src -> dest recursively (build first, call this after). */
function copyDir(src: string, dest: string) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
}

const skipAll = argv.includes("package");
const skipWeb = skipAll || argv.includes("app");
const skipApp = skipAll || argv.includes("web");
const platform = process.platform === "win32" ? "win" : process.platform === "darwin" ? "macos" : process.platform;
const target = `node24-${platform}-${process.arch}`;
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
if (!pkg.pkg.targets.includes(target)) {
  throw new Error(`Unsupported build target: ${target}`);
}
const skipDeb = target !== "node24-linux-x64" || !argv.includes("deb");
const doRelease = argv.includes("release");
const doDebug = !argv.includes("release");
const releaseDir = path.join(ROOT, "release");

console.log(`> Arguments: ${argv.length ? argv.join(" ") : "(none)"}`);
console.log(`> Web: ${skipWeb ? "reuse staged frontend" : "rebuild frontend"}`);
console.log(`> Backend: ${skipApp ? "reuse staged backend" : "rebuild backend"}`);
console.log(`> Binary: ${doRelease ? "compressed release" : "debug"} (${target})`);
console.log(`> Debian package: ${doRelease && !skipDeb ? "create" : "skip"}`);

if (doRelease) {
  console.log(`> Clearing release directory: ${releaseDir}`);
  fs.rmSync(releaseDir, { recursive: true, force: true });
  fs.mkdirSync(releaseDir, { recursive: true });
}

fs.mkdirSync(path.join(ROOT, "dist"), { recursive: true });

if (!skipWeb) {
  console.log("> Building web");
  const webDist = path.join(ROOT, "dist/web");
  fs.rmSync(webDist, { recursive: true, force: true });
  run("npm run build", path.join(ROOT, "../web"));
  copyDir(path.join(ROOT, "../web/dist"), webDist);
}

if (!skipApp) {
  console.log("> Building node app");
  const appDist = path.join(ROOT, "dist/app");
  fs.rmSync(appDist, { recursive: true, force: true });
  const apiDir = path.join(ROOT, "../api-js");
  run("npm run build", apiDir);
  copyDir(path.join(apiDir, "dist"), appDist);
  copyDir(path.join(apiDir, "node_modules"), path.join(appDist, "node_modules"));
}

fs.mkdirSync(path.join(ROOT, "dist/app"), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "dist/app/thoughts.version.json"),
  JSON.stringify({ version: pkg.version }),
);

if (doDebug) {
  console.log("> Building debug mode");
  run(`npx --no-install pkg . --target ${target}`);
}

if (doRelease) {
  const APP = "thoughts";
  const VERSION = pkg.version;
  const ARCH = "amd64";
  const BUILD_DIR = path.join(releaseDir, `${APP}-deb`);

  console.log("> Building release mode");
  run(`npx --no-install pkg . --target ${target} --compress Brotli`);

  if (!skipDeb) {
    console.log("==> Preparing Debian package...");
    fs.mkdirSync(path.join(BUILD_DIR, "DEBIAN"), { recursive: true });
    fs.mkdirSync(path.join(BUILD_DIR, "usr/bin"), { recursive: true });

    const control = `Package: ${APP}
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${ARCH}
Recommends: libwebkit2gtk-4.1-0, libxdo3
Maintainer: mikemasam <dev@masamtechnologies.com>
Description: ${APP} application
`;
    fs.writeFileSync(path.join(BUILD_DIR, "DEBIAN/control"), control);

    console.log("==> Installing binary into package...");
    fs.copyFileSync(
      path.join(ROOT, "release/thoughts"),
      path.join(BUILD_DIR, "usr/bin/thoughts"),
    );

    console.log("==> Installing desktop launcher into package...");
    const applicationsDir = path.join(BUILD_DIR, "usr/share/applications");
    fs.mkdirSync(applicationsDir, { recursive: true });
    fs.writeFileSync(
      path.join(applicationsDir, `${APP}.desktop`),
      `[Desktop Entry]
Type=Application
Name=Thoughts
Comment=Database Manager
Exec=/usr/bin/${APP}
Terminal=false
Categories=Development;Database;
`,
    );

    console.log("==> Creating DEB package...");
    run(
      `dpkg-deb -Zxz -z9 -Sextreme --root-owner-group --build "${BUILD_DIR}" "release/${APP}_${VERSION}_${ARCH}.deb"`,
    );
  }
}
