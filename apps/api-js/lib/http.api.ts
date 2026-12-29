import express from "express";
import { migrate } from "../db/db.ts";
import { configureRegistration } from "../auth/index.ts";
import cors from "cors";
import api from "../routes.ts";
import { expressCommon } from "./response.ts";
import { logger } from "./logger.ts";
import { Util } from "./util.ts";
import path from "path";
import { args, config } from "./args.ts";
import { service } from "../service/service.util.ts";
import { Server } from "http";

export function getStartPort() {
  return args.port ? Number(args.port) : config.port;
}

let _server: Server<any, any> | null = null;
export function stopServer() {
  if (!_server) return;
  _server.close();
}
export async function startServer(): Promise<number> {
  await migrate();
  await configureRegistration();
  const app = express();
  app.use(cors());
  app.use(expressCommon);
  app.use(express.json());

  if (Util.isPackaged()) {
    const webPath = path.join(import.meta.dirname, "../../web");
    logger.log("Web path:", webPath);
    app.use(express.static(webPath));
  } else {
    const webPath = path.join(import.meta.dirname, "../../web/dist");
    app.use(express.static(webPath));
  }
  app.use("/api/v1", api);
  app.use((err: any, _: any, res: any, __: any) => {
    console.log(err);
    res.$error(err.message || "Internal Server Error");
  });
  return new Promise((resolve) => {
    const port = getStartPort();
    _server = app.listen(port, async (_er) => {
      const addr = _server!.address();
      if (typeof addr === "string" || !addr || _er) {
        const s = await service?.status();
        if (s?.installed) {
          logger.info("Service already started with status = ", s.description);
        } else {
          logger.error(`Failed to start, ${_er?.message}`);
        }
        process.exit(1);
      }
      logger.log(`app.server.start`, {
        addr,
        isPackaged: Util.isPackaged(),
      });
      logger.info(`Started at http://localhost:${addr.port}`);
      resolve(addr.port);
    });
  });
}
