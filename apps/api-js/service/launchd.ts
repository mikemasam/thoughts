import { homedir } from "os";
import { join } from "path";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { logger } from "../lib/logger.ts";
import {
  EXEC_ARGS,
  EXEC_PATH,
  ENVIRONMENT,
  SERVICE_NAME,
  WORKING_DIRECTORY,
  type ServiceAdapter,
  type ServiceStatus,
  assertExecPath,
  run,
  serviceHash,
  tryRun,
} from "./common.ts";

export const launchdAdapter: ServiceAdapter = (() => {
  const LAUNCH_AGENTS_DIR = join(homedir(), "Library", "LaunchAgents");
  const PLIST_FILE = join(LAUNCH_AGENTS_DIR, `com.${SERVICE_NAME}.plist`);
  const LAUNCHD_LABEL = `com.${SERVICE_NAME}`;
  const LOG_DIR = join(homedir(), "Library", "Logs");
  const STDOUT_LOG = join(LOG_DIR, `${SERVICE_NAME}.out.log`);
  const STDERR_LOG = join(LOG_DIR, `${SERVICE_NAME}.err.log`);

  function requireLaunchdSession(): void {
    if (process.platform !== "darwin") {
      throw new Error("no launchd session available (not running on macOS)");
    }
  }

  // launchd bootstrap domain: "gui/$UID" exists for the console (GUI) session,
  // "user/$UID" is what is available over SSH or before login. Resolved once
  // per process and cached.
  let domain: string | null = null;

  async function resolveDomain(): Promise<string> {
    const uid = process.getuid?.() ?? 501;
    if (domain === null) {
      if ((await tryRun(`launchctl print gui/${uid}`)).ok) {
        domain = "gui";
      } else if ((await tryRun(`launchctl print user/${uid}`)).ok) {
        domain = "user";
        logger.log(
          `no gui session (likely SSH), using launchd user/${uid} domain`,
        );
      } else {
        // keep "gui"; commands will fail with launchctl's own error
        domain = "gui";
      }
    }
    return `${domain}/${uid}`;
  }

  function shellQuote(value: string): string {
    return `'${value.replace(/'/g, `'\\''`)}'`;
  }

  function xmlEscape(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function plistContent(hash = ""): string {
    assertExecPath();
    const envEntries = Object.entries(ENVIRONMENT)
      .map(
        ([k, v]) =>
          `        <key>${xmlEscape(k)}</key>\n        <string>${xmlEscape(v)}</string>`,
      )
      .join("\n");
    const programArgs = [EXEC_PATH, ...EXEC_ARGS]
      .map((arg) => `        <string>${xmlEscape(arg)}</string>`)
      .join("\n");

    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
      `<!-- X-Hash=${hash} -->`,
      `<plist version="1.0">`,
      `<dict>`,
      `    <key>Label</key>`,
      `    <string>${LAUNCHD_LABEL}</string>`,
      `    <key>ProgramArguments</key>`,
      `    <array>`,
      programArgs,
      `    </array>`,
      `    <key>WorkingDirectory</key>`,
      `    <string>${xmlEscape(WORKING_DIRECTORY)}</string>`,
      `    <key>EnvironmentVariables</key>`,
      `    <dict>`,
      envEntries,
      `    </dict>`,
      `    <key>KeepAlive</key>`,
      `    <dict>`,
      `        <key>SuccessfulExit</key>`,
      `        <false/>`,
      `    </dict>`,
      `    <key>RunAtLoad</key>`,
      `    <true/>`,
      `    <key>StandardOutPath</key>`,
      `    <string>${xmlEscape(STDOUT_LOG)}</string>`,
      `    <key>StandardErrorPath</key>`,
      `    <string>${xmlEscape(STDERR_LOG)}</string>`,
      `</dict>`,
      `</plist>`,
    ].join("\n");
  }

  function plistHash(): string {
    return serviceHash(plistContent());
  }

  function installedHash(): string | null {
    if (!existsSync(PLIST_FILE)) {
      return null;
    }
    const content = readFileSync(PLIST_FILE, "utf8");
    return content.match(/X-Hash=([0-9a-f]+)/)?.[1] ?? null;
  }

  function writePlistFile(content: string): void {
    mkdirSync(LAUNCH_AGENTS_DIR, { recursive: true });
    mkdirSync(LOG_DIR, { recursive: true });
    writeFileSync(PLIST_FILE, content, "utf8");
  }

  async function bootout(): Promise<void> {
    await run(
      `launchctl bootout ${(await resolveDomain())}/${LAUNCHD_LABEL}`,
    ).catch(() => {});
  }

  return {
    isInstalled(): boolean {
      return existsSync(PLIST_FILE);
    },

    async install(update?: boolean): Promise<void> {
      requireLaunchdSession();
      const _installed_hash = installedHash();
      if (_installed_hash !== null) {
        if (!update) {
          logger.log(`service ${SERVICE_NAME} is already installed`);
          return;
        }
        if (_installed_hash === plistHash()) {
          logger.log(`service ${SERVICE_NAME} is up to date`);
          return;
        }
      }
      await bootout();
      writePlistFile(plistContent(plistHash()));
      await run(
      `launchctl bootstrap ${await resolveDomain()} ${shellQuote(PLIST_FILE)}`,
    );
      logger.log(`service ${SERVICE_NAME} installed`);
    },

    async uninstall(): Promise<void> {
      requireLaunchdSession();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return;
      }
      await bootout();
      rmSync(PLIST_FILE, { force: true });
      logger.log(`service ${SERVICE_NAME} uninstalled`);
    },

    async restart(): Promise<ServiceStatus> {
      await this.stop();
      return this.start();
    },
    async start(): Promise<ServiceStatus> {
      requireLaunchdSession();
      await this.install();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return this.status();
      }
      await run(
      `launchctl kickstart -k ${(await resolveDomain())}/${LAUNCHD_LABEL}`,
    );
      return this.status();
    },

    async stop(): Promise<void> {
      requireLaunchdSession();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return;
      }
      await bootout();
    },

    async logs(lines = 100): Promise<string> {
      requireLaunchdSession();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return "";
      }
      const result = await tryRun(
        `tail -n ${lines} ${shellQuote(STDOUT_LOG)} ${shellQuote(STDERR_LOG)}`,
      );
      return result.ok ? result.stdout.replace(/^==> .*<==$/gm, "").trim() : "";
    },

    async status(): Promise<ServiceStatus> {
      requireLaunchdSession();
      const installed = this.isInstalled();
      if (!installed) {
        return {
          description: "service not installed",
          installed: false,
          active: false,
          enabled: false,
        };
      }

      const printed = await tryRun(
        `launchctl print ${(await resolveDomain())}/${LAUNCHD_LABEL}`,
      );
      const loaded = printed.ok;
      const activeState = !loaded
        ? "not loaded"
        : /pid = \d+|state = running/.test(printed.stdout)
          ? "active"
          : "inactive";
      const enabled = loaded
        ? !/^\s*disabled = true\b/m.test(printed.stdout)
        : true;

      return {
        description: `${activeState} (${enabled ? "enabled" : "disabled"})`,
        installed,
        active: activeState === "active",
        enabled,
      };
    },
  } as ServiceAdapter;
})();
