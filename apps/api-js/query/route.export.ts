import { Router, type Request, type Response } from "express";
import { load_connection } from "./connection.ts";
import { logger } from "../lib/logger.ts";
import { DateTime } from "luxon";

const cache = new Map();

export const reader_export_api = Router();

reader_export_api.get("/export", async (req, res: any) => {
  return download_export(req, res);
});

export async function prepare_export(req: Request, res: Response) {
  let body = req.body;
  let _key_uuid = crypto.randomUUID();
  const userId = (req as any).$session.user.id;

  const con = await load_connection(
    body.server_connection_id,
    body.connection_id,
    body.dbname,
    userId,
  );
  if (!con) {
    return (res as any).$error("Failed to connect to", null, 503);
  }

  cache.set(_key_uuid, { body, userId, time: DateTime.now().toMillis() });
  return (res as any).$ok({
    key: _key_uuid,
  });
}
export async function download_export(req: Request, res: Response) {
  let _key_uuid = req.query.key;
  const _cache_item = cache.get(_key_uuid);
  cache.delete(_key_uuid);
  if (!_cache_item || Date.now() - _cache_item.time > 300_000) {
    return (res as any).$error("Not found");
  }
  const { body, userId } = _cache_item;
  const con = await load_connection(
    body.server_connection_id,
    body.connection_id,
    body.dbname,
    userId,
  );
  if (!con) {
    return (res as any).$error("Failed to connect to", null, 503);
  }

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="download.csv"');
  logger.log(`Starting`, body.sql);
  let headerWritten = false;

  const onRow = async (action: any, row: any) => {
    if (action != "row") {
      res.end();
      return;
    }
    if (!headerWritten) {
      res.write(Object.keys(row).map(escapeCsv).join(",") + "\r\n");
      headerWritten = true;
    }

    if (!res.write(rowToCsv(row))) {
      await waitForDrain(res);
    }
  };
  await con!.query(
    {
      sql: body.sql,
      values: [],
    },
    onRow,
  );
}

function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";

  const str = String(value);

  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function rowToCsv(row: any): string {
  return Object.values(row).map(escapeCsv).join(",") + "\r\n";
}

function waitForDrain(res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    res.once("drain", resolve);
    res.once("close", () => reject(new Error("Client disconnected")));
    res.once("error", reject);
  });
}
