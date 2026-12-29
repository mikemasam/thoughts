// Run in the CI checkout of apps/api-rust. Keep all dependency versions locked.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const { GITHUB_ENV, GITHUB_EVENT_NAME, GITHUB_REF_NAME } = process.env;
if (!GITHUB_ENV) throw new Error("Expected a GitHub Actions checkout");

const manifest = readFileSync("Cargo.toml", "utf8");
const packageVersion = /(name = "thoughts-api"\r?\nversion = ")([^"]+)"/;
const current = packageVersion.exec(manifest)?.[2];
const version = GITHUB_EVENT_NAME === "push"
  ? GITHUB_REF_NAME?.match(/^v(\d+\.\d+\.\d+)$/)?.[1]
  : current;
if (!current || !version) throw new Error("Expected a thoughts-api version and vX.Y.Z tag");

for (const file of ["Cargo.toml", "Cargo.lock"]) {
  const source = readFileSync(file, "utf8");
  if (packageVersion.exec(source)?.[2] !== current) {
    throw new Error(`Mismatched thoughts-api version in ${file}`);
  }
  writeFileSync(file, source.replace(packageVersion, (_, prefix) => `${prefix}${version}"`));
}

const config = JSON.parse(readFileSync("tauri.conf.json", "utf8"));
config.version = version;
writeFileSync("tauri.conf.json", JSON.stringify(config, null, 2) + "\n");
appendFileSync(GITHUB_ENV, `THOUGHTS_VERSION=${version}\n`);
