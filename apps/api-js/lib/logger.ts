import { args } from "./args.ts";
export class logger {
  public static error(msg: string, opts?: Object) {
    console.error("Thoughts:", msg, opts ?? "");
    const gt = globalThis as any;
    if (gt._sentry_logger) {
      gt._sentry_logger.error(msg, opts);
    }
  }
  public static log(msg: string, opts?: Object) {
    if (!args.verbose) return;
    console.log("Thoughts:", msg, opts ?? "");
    const gt = globalThis as any;
    if (gt._sentry_logger) {
      gt._sentry_logger.info(msg, opts);
    }
  }
  public static debug(msg: string, opts?: Object) {
    if (!args.verbose) return;
    console.log("Thoughts:", msg, opts ?? "");
  }
  public static info(msg: string, opts?: Object) {
    console.log("Thoughts:", msg, opts ?? "");
  }
}
