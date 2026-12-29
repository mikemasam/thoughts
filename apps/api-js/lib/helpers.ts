import os from "os";
import fs from "fs";
import path from "path";
export class Helpers {
  public static isPackaged() {
    //console.log((process as any).pkg);
    //return electron.app?.isPackaged;
    return typeof (process as any).pkg !== "undefined";
  }
  static getConfigDir(...childs: string[]) {
    const app_name = "thoughts";
    const config_dir =
      process.platform === "win32"
        ? path.join(process.env.APPDATA ?? "config", app_name)
        : process.platform === "darwin"
          ? path.join(os.homedir(), "Library", "Preferences", app_name)
          : path.join(os.homedir(), ".config", app_name);
    const full = path.join(config_dir, ...childs);
    try {
      fs.mkdirSync(full, { recursive: true });
      return full;
    } catch (err: any) {
      console.error("app.config.fail", { error: err });
      throw new Error(
        `Failed to create config directory: ${full}\n${err.message}`,
      );
    }
  }
}
