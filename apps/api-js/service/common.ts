import { exec } from "child_process";
import { promisify } from "util";
import { homedir } from "os";
import { createHash } from "crypto";
import { readFileSync, statSync } from "fs";

export const execAsync = promisify(exec);

export async function tryRun(
  command: string,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout } = await execAsync(command);
    return { ok: true, stdout, stderr: "" };
  } catch (err) {
    const error = err as { stdout?: string; stderr?: string; message: string };
    return {
      ok: false,
      stdout: error.stdout?.trim() ?? "",
      stderr: error.stderr?.trim() || error.message,
    };
  }
}

export async function run(command: string): Promise<string> {
  const result = await tryRun(command);
  if (!result.ok) {
    throw new Error(result.stderr || "command failed");
  }
  return result.stdout;
}

export const SERVICE_NAME = "thoughts";
export const SERVICE_DESCRIPTION = "Thoughts";
export const EXEC_PATH = process.execPath;
export const EXEC_ARGS: string[] = ["--server"];
export const WORKING_DIRECTORY = homedir();
export const ENVIRONMENT: Record<string, string> = {};
export const RESTART = "on-failure";

export interface ServiceStatus {
  description: string;
  installed: boolean;
  active: boolean;
  enabled: boolean;
}

export interface ServiceAdapter {
  isInstalled(): boolean;
  install(update?: boolean): Promise<void>;
  uninstall(): Promise<void>;
  restart(): Promise<ServiceStatus>;
  start(): Promise<ServiceStatus>;
  stop(): Promise<void>;
  logs(lines?: number): Promise<string>;
  status(): Promise<ServiceStatus>;
}

export function assertExecPath(): void {
  if (process.execPath.indexOf("thoughts") == -1) {
    throw `Failed to install service`;
  }
}

export function hashOf(content: string): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 12);
}

let cachedBinaryHash: string | null = null;

/** sha256 of the running binary, cached per process. "" if unreadable. */
export function binaryHash(): string {
  if (cachedBinaryHash === null) {
    try {
      statSync(EXEC_PATH);
      cachedBinaryHash = createHash("sha256")
        .update(readFileSync(EXEC_PATH))
        .digest("hex");
    } catch {
      cachedBinaryHash = "";
    }
  }
  return cachedBinaryHash;
}

/**
 * Install marker hash: content of the unit/plist combined with the binary
 * digest, so it changes when either the service file config or the binary
 * itself is replaced.
 */
export function serviceHash(content: string): string {
  return hashOf(`${content}\nbinary=${binaryHash()}`);
}
