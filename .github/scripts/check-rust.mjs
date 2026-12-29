import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const [, , filename, version] = process.argv;
const binary = resolve(filename);
const actual = execFileSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000 });
assert.equal(actual.trim().split(/\s+/).at(-1), version, "Incorrect packaged version");
// Never install or change real services on a release runner.
const help = execFileSync(binary, ["--help"], { encoding: "utf8", timeout: 10_000 });
for (const action of ["install", "start", "stop", "restart", "status", "logs", "uninstall"]) {
  assert.ok(help.includes(`--${action}`), `Missing service command --${action}`);
}

// Start outside the checkout so a missing embedded frontend cannot pass the check.
const cwd = mkdtempSync(join(tmpdir(), "thoughts-smoke-"));
// Exercise automatic upgrades in an isolated copy of the platform's install directory.
const configDir = process.platform === "win32" ? cwd
  : join(cwd, process.platform === "darwin" ? "Library/Preferences" : ".config");
const dir = join(configDir, "thoughts");
mkdirSync(dir, { recursive: true });
const source = join(dir, "thoughts.db");
const legacy = new DatabaseSync(source);
legacy.exec(`
  CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT, email TEXT, password_hash TEXT);
  CREATE TABLE server_connections(id INTEGER PRIMARY KEY, name TEXT, dbtype TEXT,
    hostname TEXT, username TEXT, password TEXT);
  INSERT INTO server_connections VALUES(7,'Example','postgres','localhost','example','fixture');
  CREATE TABLE session_tabs(id INTEGER PRIMARY KEY, server_connection_id INTEGER, label TEXT);
  INSERT INTO session_tabs VALUES(8,7,'Saved query');
`);
const credentials = { email: "test@example.org", password: "temporary password" };
const hash = createHmac("sha256", "secret").update(credentials.password).digest("hex");
legacy.prepare("INSERT INTO users VALUES (1, 'Example', ?, ?)").run(credentials.email, hash);
legacy.close();
const before = readFileSync(source);
const server = spawn(binary, [
  "--server", "--managed-server", "--database", join(dir, "thoughts-rust.db"), "--port", "0",
], {
  cwd, stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, HOME: cwd, APPDATA: cwd, USERPROFILE: cwd },
});
const closed = once(server, "close");
const timeout = setTimeout(() => server.kill(), 30_000);

try {
  let origin;
  for await (const line of createInterface({ input: server.stdout })) {
    console.log(line);
    origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (origin) break;
  }
  assert.ok(origin, "Server failed to start or did not report the local address");
  const get = async (path) => {
    const response = await fetch(new URL(path, origin), {
      redirect: "error", signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200, path);
    return response;
  };
  const key = readFileSync(join(dir, "thoughts-rust-service.key"));
  assert.equal(key.length, 32);
  const proof = await (await get("/api/v1/service/release-check")).text();
  assert.equal(proof, createHmac("sha256", key).update("release-check").digest("hex"));
  const config = await (await get("/api/v1/auth/config")).json();
  assert.equal(config.success, true);
  assert.match(config.data.auth.registration_message, /--allow-registration/);
  const login = await fetch(new URL("/api/v1/auth/login", origin), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials), signal: AbortSignal.timeout(10000),
  }).then(response => response.json());
  assert.equal(login.success, true, "Could not sign in with an imported JS account");
  const tabs = await fetch(new URL("/api/v1/tools/sessions", origin), {
    headers: { Authorization: "Bearer " + login.data.token }, signal: AbortSignal.timeout(5000),
  }).then(response => response.json());
  assert.equal(tabs.data.data[0].label, "Saved query");
  assert.deepEqual(readFileSync(source), before, "Original JS file changed");
  const html = await (await get("/")).text();
  assert.match(html, /id="root"/);
  const entry = html.match(/<script[^>]+src="((?:\.\/|\/)assets\/[^"]+\.js)"/)?.[1];
  assert.ok(entry, "Missing bundled frontend entry point");
  assert.ok((await (await get(entry)).arrayBuffer()).byteLength, "Empty frontend bundle");
  console.log(`Thoughts ${version} passed the server and embedded frontend checks.`);
} finally {
  clearTimeout(timeout);
  server.kill();
  await closed;
  rmSync(cwd, { recursive: true, force: true });
}
