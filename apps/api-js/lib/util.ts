//import electron from "electron";
import crypto from "crypto";
import fs, { readFileSync } from "fs";
import path from "path";
import { logger } from "./logger.ts";
import { Helpers } from "./helpers.ts";
export class Util {
  public static isElectron(): any {
    //return electron.app;
    return false;
  }

  public static isPackaged() {
    //console.log((process as any).pkg);
    //return electron.app?.isPackaged;
    return typeof (process as any).pkg !== "undefined";
  }
  public static hash(message: string) {
    return crypto.createHmac("sha256", "secret").update(message).digest("hex");
  }
  public static verify(hash: string, message: string) {
    return hash == this.hash(message);
  }
  static getDeviceId() {
    const idFile = path.join(Helpers.getConfigDir(), ".auth.key");
    if (fs.existsSync(idFile)) {
      return fs.readFileSync(idFile, "utf8");
    }
    const id = crypto.randomUUID();
    fs.writeFileSync(idFile, id);
    return id;
  }

  static getVersion() {
    try {
      const _v_str = readFileSync(
        path.join(import.meta.dirname, "../thoughts.version.json"),
        {
          encoding: "utf8",
        },
      );
      const vv = JSON.parse(_v_str);
      return vv.version;
    } catch (e) {
      logger.error("Failed to load version file");
      return "";
    }
  }
}

export const ztrim = <T extends Record<string, any>>(data: T): Partial<T> => {
  const cleaned: Partial<T> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) {
      cleaned[k as keyof T] = v;
    }
  }
  return cleaned;
};
