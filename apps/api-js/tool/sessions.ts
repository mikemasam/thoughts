import { Router } from "express";
import z from "zod";
import db from "../db/db.ts";
import { ztrim } from "../lib/util.ts";
import { DateTime } from "luxon";
import { visibleConnections } from "../query/connection.ts";
import { find_session_by_id, visibleSessions } from "./util.ts";

const sessions_api = Router();

sessions_api.get("/sessions", async (req, res: any) => {
  const search_params: any = req.query;
  let query = visibleSessions((req as any).$session.user.id);
  if (search_params.status) {
    query = query.where("s.status", search_params.status);
  }
  if (search_params.filter) {
    query = query.where(function () {
      this.where("s.label", "like", `%${search_params.filter}%`).orWhere(
        "s.sql",
        "like",
        `%${search_params.filter}%`,
      );
    });
  }
  await res.$paginate(query.orderBy("s.id", "desc"));
});

sessions_api.post("/sessions", async (req, res: any) => {
  const sessionSchema = z.object({
    label: z.string().min(2),
    server_connection_id: z.number(),
    dbname: z.string(),
    sql: z.string().optional(),
  });
  const body = sessionSchema.safeParse(req.body);
  if (!body.success) {
    return res.$error(
      body.error.issues.map((i) => `${i.path}=${i.message}`).join(", "),
    );
  }

  const user_id = (req as any).$session.user.id;
  const connection = await visibleConnections(user_id)
    .where("id", body.data.server_connection_id)
    .first("id");
  if (!connection) return res.$error("Connection not found", null, 404);

  const [created] = await db("session_tabs").insert(body.data, ["id"]);
  const session = await find_session_by_id(created.id, user_id);
  res.$created(session);
});

sessions_api.put("/sessions/:id", async (req, res: any) => {
  const schema = z
    .object({
      label: z.string().min(2).optional(),
      sql: z.string().optional(),
      status: z.string().optional(),
    })
    .transform(ztrim);
  const result = schema.safeParse(req.body);
  if (!result.success) {
    return res.$error(
      result.error.issues.map((i) => `${i.path}=${i.message}`).join(", "),
    );
  }
  const { id } = req.params;
  const user_id = (req as any).$session.user.id;
  const item = await db("session_tabs")
    .where({ id })
    .whereIn("server_connection_id", visibleConnections(user_id).select("id"))
    .update({
      ...result.data,
      updated_at: DateTime.now().toSQL(),
    });
  if (!item) {
    return res.$error("Session not found", null, 404);
  }
  const session = await find_session_by_id(Number(id), user_id);
  res.$ok(session);
});

sessions_api.get("/sessions/:id", async (req, res: any) => {
  const { id } = req.params;
  const session = await find_session_by_id(Number(id), (req as any).$session.user.id);
  if (!session) return res.$error("Session not found", null, 404);
  res.$ok(session);
});

export { sessions_api };
