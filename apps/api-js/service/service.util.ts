import { launchdAdapter } from "./launchd.ts";
import { systemdAdapter } from "./systemd.ts";
import type { ServiceAdapter } from "./common.ts";

export function getService(): ServiceAdapter | undefined {
  if (process.platform === "win32") {
    return undefined;
  }
  if (process.platform === "darwin") {
    return launchdAdapter;
  }
  if (process.platform === "linux") {
    return systemdAdapter;
  }
  throw new Error(
    `no service backend available for platform ${process.platform}`,
  );
}

export const service = getService();

/** @deprecated legacy alias for existing callers (e.g. rt.server.ts) */
export const systemd = service;

export type { ServiceAdapter, ServiceStatus } from "./common.ts";
