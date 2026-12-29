import { Router } from "express";
import { drivers, destroy_connection, find_connection, load_connection } from "./connection.ts";
import db from "../db/db.ts";
import { logger } from "../lib/logger.ts";
import { prepare_export } from "./route.export.ts";
import {
  finish_query_history,
  record_query_history,
} from "./history.ts";

const reader_api = Router();
const writeKeyword =
  /\b(?:INSERT|UPDATE|DELETE|MERGE|REPLACE|UPSERT|TRUNCATE|CREATE|ALTER|DROP|RENAME|GRANT|REVOKE|CALL|EXEC|EXECUTE)\b/i;
const readOnlyMessage = "This connection is read-only";

reader_api.post("/export", async (req, res: any) => {
  return prepare_export(req, res);
});
reader_api.post("/query", async (req, res: any) => {
  const body = req.body;
  if (typeof body?.sql !== "string") {
    return res.$error("Invalid SQL", null, 400);
  }
  const history_id = await record_query_history({
    user_id: (req as any).$session.user.id,
    tab_id: body.tab_id,
    sql: body.sql,
    server_connection_id: body.server_connection_id,
    connection_id: body.connection_id,
    dbname: body.dbname,
    submitted_at_ms: Date.now(),
  });

  let data;
  try {
    const [con, con_message, readOnly] = await find_connection(
      body.server_connection_id,
      body.connection_id,
      (req as any).$session.user.id,
    );
    if (!con) {
      await finish_query_history(history_id, {
        status: "failed",
        error_message: con_message,
      });
      return res.$error(con_message, null, 503);
    }
    const keyword = readOnly && !drivers[con.server_connection.dbtype].nativeReadOnly
      ? body.sql.match(writeKeyword)?.[0]
      : undefined;
    if (keyword) {
      const message = `${readOnlyMessage}. Blocked keyword: ${keyword.toUpperCase()}.`;
      await finish_query_history(history_id, {
        status: "failed",
        error_message: message,
      });
      return res.$error(message, null, 403);
    }
    logger.log("Starting", body.sql);
    data = await con.query({ sql: body.sql, values: [] });
    logger.log("End", body.sql);
  } catch (error) {
    await finish_query_history(history_id, {
      status: "failed",
      error_message: "Query execution failed",
    });
    throw error;
  }
  if (data.error) {
    await finish_query_history(history_id, {
      status: "failed",
      error_message: data.message || "Query execution failed",
    });
    return res.$error(data.message, data);
  }
  await finish_query_history(history_id, { status: "success" });
  return res.$ok(data, data.message);
});

reader_api.get("/query/history", async (req, res: any) => {
  const { tab_id } = req.query;
  if (typeof tab_id !== "string" || !tab_id.trim()) {
    return res.$error("Invalid tab_id", null, 400);
  }

  const query = db("query_history")
    .where({ user_id: (req as any).$session.user.id, tab_id })
    .select(
      "id",
      "tab_id",
      "sql",
      "server_connection_id",
      "connection_id",
      "dbname",
      "submitted_at_ms",
      "status",
      "error_message",
    )
    .orderBy("id", "desc");
  return res.$paginate(query);
});

reader_api.post("/patch", async (req, res: any) => {
  const body = req.body;
  const [con, con_message, readOnly] = await find_connection(
    body.server_connection_id,
    body.connection_id,
    (req as any).$session.user.id,
  );
  if (!con) {
    return res.$error(con_message, null, 503);
  }
  if (readOnly) {
    const message = `${readOnlyMessage}. Row changes are blocked.`;
    return res.$error(
      message,
      { status: "FAILED", message, changed: 0, changes: [] },
      403,
    );
  }
  const data = await con.patch({
    lines: body.lines,
  });
  if (data.status === "FAILED") {
    return res.$error(data.message, data);
  }
  return res.$ok(data, data.message);
});
reader_api.post("/connect", async (req, res: any) => {
  const body = req.body;
  let connection_id = body.connection_id;
  if (body.renew) {
    await destroy_connection(
      body.server_connection_id,
      connection_id,
      (req as any).$session.user.id,
    );
    connection_id = null;
  }
  if (!connection_id) connection_id = crypto.randomUUID();
  const con = await load_connection(
    body.server_connection_id,
    connection_id,
    body.dbname,
    (req as any).$session.user.id,
  );
  return res.$ok(
    {
      connection_id: con.connection_id,
    },
    `Connected to ${con.dbname} Database .`,
  );
});
export { reader_api };
