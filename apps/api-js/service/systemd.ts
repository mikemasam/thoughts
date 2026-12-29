import { join } from "path";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { logger } from "../lib/logger.ts";
import {
  EXEC_ARGS,
  EXEC_PATH,
  ENVIRONMENT,
  RESTART,
  SERVICE_DESCRIPTION,
  SERVICE_NAME,
  WORKING_DIRECTORY,
  type ServiceAdapter,
  type ServiceStatus,
  assertExecPath,
  run,
  serviceHash,
  tryRun,
} from "./common.ts";
import { homedir } from "os";

export const systemdAdapter: ServiceAdapter = (() => {
  const SYSTEMD_DIR = join(homedir(), ".config", "systemd", "user");
  const UNIT_FILE = join(SYSTEMD_DIR, `${SERVICE_NAME}.service`);

  function requireSystemdSession(): void {
    if (!process.env.XDG_RUNTIME_DIR) {
      throw new Error(
        "no systemd user session available (XDG_RUNTIME_DIR is not set)",
      );
    }
  }

  function formatEnvLine(key: string, value: string): string {
    if (/[\n\r]/.test(value)) {
      throw `environment value for ${key} contains a newline`;
    }
    const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `Environment="${key}=${escaped}"`;
  }

  function unitContent(hash = ""): string {
    assertExecPath();
    const envLines = Object.entries(ENVIRONMENT)
      .map(([k, v]) => formatEnvLine(k, v))
      .join("\n");
    const execLine = [EXEC_PATH, ...EXEC_ARGS].join(" ");

    return [
      "[Unit]",
      `Description=${SERVICE_DESCRIPTION}`,
      `X-Hash=${hash}`,
      "After=network.target",
      "",
      "[Service]",
      `ExecStart=${execLine}`,
      `WorkingDirectory=${WORKING_DIRECTORY}`,
      envLines || null,
      `Restart=${RESTART}`,
      "",
      "[Install]",
      "WantedBy=default.target",
      "",
    ]
      .filter((line) => line !== null)
      .join("\n");
  }

  function unitHash(): string {
    return serviceHash(unitContent());
  }

  function installedHash(): string | null {
    if (!existsSync(UNIT_FILE)) {
      return null;
    }
    const content = readFileSync(UNIT_FILE, "utf8");
    return content.match(/^X-Hash=(.*)$/m)?.[1]?.trim() ?? null;
  }

  function writeUnitFile(content: string): void {
    mkdirSync(SYSTEMD_DIR, { recursive: true });
    writeFileSync(UNIT_FILE, content, "utf8");
  }

  return {
    isInstalled(): boolean {
      return existsSync(UNIT_FILE);
    },

    async install(update?: boolean): Promise<void> {
      requireSystemdSession();
      const _installed_hash = installedHash();
      if (_installed_hash !== null) {
        if (!update) {
          logger.log(`service ${SERVICE_NAME} is already installed`);
          return;
        }
        if (_installed_hash === unitHash()) {
          logger.log(`service ${SERVICE_NAME} is up to date`);
          return;
        }
      }
      writeUnitFile(unitContent(unitHash()));
      await run("systemctl --user daemon-reload");
      await run(`systemctl --user enable ${SERVICE_NAME}.service`);
      logger.log(`service ${SERVICE_NAME} installed`);
    },

    async uninstall(): Promise<void> {
      requireSystemdSession();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return;
      }
      await run(`systemctl --user stop ${SERVICE_NAME}.service`).catch(
        () => {},
      );
      await run(`systemctl --user disable ${SERVICE_NAME}.service`).catch(
        () => {},
      );
      rmSync(UNIT_FILE, { force: true });
      await run("systemctl --user daemon-reload");
      logger.log(`service ${SERVICE_NAME} uninstalled`);
    },

    async restart(): Promise<ServiceStatus> {
      await this.stop();
      return this.start();
    },
    async start(): Promise<ServiceStatus> {
      requireSystemdSession();
      await this.install(true);
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return this.status();
      }
      await run(`systemctl --user restart ${SERVICE_NAME}.service`);
      return this.status();
    },

    async stop(): Promise<void> {
      requireSystemdSession();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return;
      }
      await run(`systemctl --user stop ${SERVICE_NAME}.service`);
    },

    async logs(lines = 100): Promise<string> {
      requireSystemdSession();
      if (!this.isInstalled()) {
        logger.error(`service ${SERVICE_NAME} is not installed`);
        return "";
      }
      return run(
        `journalctl --user -u ${SERVICE_NAME}.service -n ${lines} --no-pager`,
      );
    },

    async status(): Promise<ServiceStatus> {
      requireSystemdSession();
      const installed = this.isInstalled();
      if (!installed) {
        return {
          description: "service not installed",
          installed: false,
          active: false,
          enabled: false,
        };
      }

      const [activeRes, enabledRes] = await Promise.all([
        tryRun(`systemctl --user is-active ${SERVICE_NAME}.service`),
        tryRun(`systemctl --user is-enabled ${SERVICE_NAME}.service`),
      ]);

      const activeState = activeRes.stdout.trim() || "unknown";
      const enabledState =
        enabledRes.stdout.trim() === "enabled" ? "enabled" : "disabled";

      return {
        description: `${activeState} (${enabledState})`,
        installed,
        active: activeState === "active",
        enabled: enabledState === "enabled",
      };
    },
  } as ServiceAdapter;
})();
