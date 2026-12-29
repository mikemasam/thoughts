import { Router, type Request } from "express";
import z from "zod";
import db from "../db/db.ts";
import { connectionSchema, drivers, prepareConnection, visibleConnections } from "../query/connection.ts";

const con_api = Router();
const readOnlySchema = z.object({ read_only: z.boolean() });

function userId(req: Request): number {
  return (req as any).$session.user.id;
}

function savedConnection(req: Request) {
  return visibleConnections(userId(req)).where("id", Number(req.params.id));
}

con_api.get("/connections/:id/read-only", async (req, res: any) => {
  const connection = await savedConnection(req).first("access_control");
  if (!connection) return res.$error("Connection not found", null, 404);
  return res.$ok({ read_only: Boolean(connection.access_control) });
});

con_api.patch("/connections/:id/read-only", async (req, res: any) => {
  const body = readOnlySchema.safeParse(req.body);
  if (!body.success) return res.$error(body.error);

  const updated = await savedConnection(req).update({ access_control: body.data.read_only });
  if (!updated) return res.$error("Connection not found", null, 404);
  return res.$ok(body.data);
});

con_api.get("/connections", async (req, res: any) => {
  await res.$paginate(visibleConnections(userId(req)));
});

con_api.post("/connections", async (req, res: any) => {
  const body = connectionSchema.safeParse(req.body);
  if (!body.success) return res.$error(body.error);
  const data = await prepareConnection(body.data, userId(req));
  const result = await db("server_connections").insert(data, ["id"]);
  res.$created(result);
});

con_api.post("/connections/test", async (req, res: any) => {
  const body = connectionSchema.safeParse(req.body);
  if (!body.success) return res.$error(body.error);
  const driver = drivers[body.data.dbtype];
  return res.$ok(await driver.testConnection(body.data));
});

con_api.get("/connections/:id", async (req, res: any) => {
  const result = await savedConnection(req).first();
  if (!result) return res.$error("Connection not found", null, 404);
  res.$ok(result);
});

con_api.put("/connections/:id", async (req, res: any) => {
  const body = connectionSchema.safeParse(req.body);
  if (!body.success) return res.$error(body.error);
  const current = await savedConnection(req).first("dbtype", "dbname");
  if (!current) return res.$error("Connection not found", null, 404);
  const data = await prepareConnection(body.data, userId(req), current);
  const result = await savedConnection(req).update(data);
  if (!result) return res.$error("Connection not found", null, 404);
  res.$ok(result);
});

con_api.delete("/connections/:id", async (req, res: any) => {
  const updated = await savedConnection(req).update({ status: "ARCHIVED" });
  if (!updated) return res.$error("Connection not found", null, 404);
  return res.$ok(null, "Connection archived");
});

export { con_api };
