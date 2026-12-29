import { parseArgs, type ParseArgsConfig } from "node:util";
import fs from "node:fs";
import { parse } from "yaml";
import { Helpers } from "./helpers.ts";

const defaultConfig = {
  appname: "Thoughts",
  port: 5656,
  auth: {
    login: true,
    create_account: true,
  },
  pg: {
    query_timeout: 20,
    connection_timeout: 20,
  },
  ai: {
    vercel: {
      api_key: "",
    },
  },
};
const get_config = (): typeof defaultConfig => {
  const files = ["config.yaml", "config.yml"];
  let _config = deepMerge(defaultConfig, {});
  const config_dir = Helpers.getConfigDir();
  for (let file of files) {
    try {
      let __config = parse(fs.readFileSync(`${config_dir}/${file}`, "utf8"));
      _config = deepMerge(_config, __config);
      break;
    } catch (_) {}
    try {
      let __config = parse(fs.readFileSync(`./${file}`, "utf8"));
      _config = deepMerge(_config, __config);
      break;
    } catch (_) {}
  }
  //console.log(_config);
  return _config;
};

const options = {
  "allow-registration": { type: "boolean" },
  serve: { type: "boolean" },
  server: { type: "boolean" },
  status: { type: "boolean" },
  start: { type: "boolean" },
  stop: { type: "boolean" },
  restart: { type: "boolean" },
  uninstall: { type: "boolean" },
  port: { type: "string", default: "5656" },
  help: { type: "boolean", short: "h" },
  logs: { type: "boolean" },
  verbose: { type: "boolean" },
  version: { type: "boolean", short: "v" },
  debug: { type: "boolean" },
} satisfies ParseArgsConfig["options"];
export function print_help() {
  console.log("Usage: thoughts [options] if no option supplied application will start as a desktop");
  for (const [name, option] of Object.entries(options)) {
    const short = "short" in option ? `-${option.short}, ` : "    ";
    const value = option.type === "string" ? " <value>" : "";
    const hint = name === "allow-registration" ? "  Allow one signup during this run" : "";
    console.log(`  ${short}--${name}${value}${hint}`);
  }
}
function get_args() {
  try {
    const { values: args, positionals } = parseArgs({
      options,
      strict: true,
      allowPositionals: true,
    });
    return { args, positionals };
  } catch (error: any) {
    const message =
      error instanceof Error ? error.message : "Invalid arguments";
    console.error(`Error: ${message}`);
    print_help();
    process.exit(1);
  }
}
const config = get_config();
const { args, positionals: argsPositionals } = get_args();
export { args, config, argsPositionals };

function deepMerge<T extends Record<string, any>>(
  target: T,
  source: Partial<T>,
): T {
  const result = structuredClone(target);

  for (const key of Object.keys(source) as (keyof T)[]) {
    const sourceValue = source[key];
    const targetValue = result[key];

    result[key] =
      sourceValue !== null &&
      targetValue !== null &&
      typeof sourceValue === "object" &&
      typeof targetValue === "object" &&
      !Array.isArray(sourceValue) &&
      !Array.isArray(targetValue)
        ? deepMerge(targetValue, sourceValue as any)
        : (structuredClone(sourceValue) as T[keyof T]);
  }

  return result;
}
