import db from "../db/db.ts";
import { Mutex } from "async-mutex";
import z from "zod";
import type { DbAdapter, SavedConnection, ConnectionInput, CurrentConnection } from "./adapter.ts";
import { PgAdapter } from "./pg.adapter.ts";
import { type ServerConnection } from "../types.ts";
import { MysqlAdapter } from "./mysql.adapter.ts";
import { SQLiteAdapter } from "./sqlite.adapter.ts";

const networkSchema = z.object({
  dbtype: z.enum(["postgres", "mysql"]),
  name: z.string().min(2),
  hostname: z.string(),
  port: z.string().optional(),
  dbname: z.string(),
  username: z.string(),
  password: z.string(),
});

export const connectionSchema = z.union([networkSchema, SQLiteAdapter.schema]);

function networkDriver(Adapter: typeof PgAdapter | typeof MysqlAdapter) {
  return {
    shared: true,
    nativeReadOnly: false,
    testConnection: Adapter.testConnection,
    prepare: (input: ConnectionInput) => input,
    aiDatabaseName: (name: string) => name,
    previewSql: (table: string) => `select * from ${table} limit 100`,
    open(con: SavedConnection, id: string, _user: number, dbname?: string | null, cached?: DbAdapter) {
      return cached ?? new Adapter(con, id, dbname ?? con.dbname);
    },
  };
}

export const drivers = {
  postgres: networkDriver(PgAdapter),
  mysql: networkDriver(MysqlAdapter),
  sqlite: SQLiteAdapter,
};

export const databases = Object.keys(drivers) as ServerConnection["dbtype"][];
const sharedTypes = databases.filter((type) => drivers[type].shared);

export async function prepareConnection(input: ConnectionInput, userId: number, current?: CurrentConnection) {
  const driver = drivers[input.dbtype];
  if (current && drivers[current.dbtype].shared !== driver.shared) {
    throw new Error("Create a new connection to switch between private and shared databases");
  }
  return driver.prepare(input, userId);
}

const adapters: DbAdapter[] = [];
const mutex = new Mutex();

export function visibleConnections(userId: number) {
  return db<SavedConnection>("server_connections")
    .where("status", "ACTIVE")
    .where(function () {
      this.whereIn("dbtype", sharedTypes).orWhere("user_id", userId);
    });
}

export async function destroy_connection(
  serverId: number,
  connectionId: string,
  userId: number,
) {
  if (!connectionId) return;
  await mutex.runExclusive(async () => {
    const con = await visibleConnections(userId).where("id", serverId).first();
    if (!con) return;
    const pos = adapters.findIndex(
      (c) => c.connection_id === connectionId && c.server_connection.id === con.id,
    );
    if (pos === -1) return;
    await adapters[pos].destroy();
    adapters.splice(pos, 1);
  });
}

export async function load_connection(
  server_connection_id: number,
  connection_id: string,
  dbname: string | null | undefined,
  userId: number,
): Promise<DbAdapter> {
  return mutex.runExclusive(async () => {
    const con = await visibleConnections(userId).where("id", server_connection_id).first();
    if (!con) throw new Error("Connection not found");
    const found = adapters.findIndex(
      (c) => c.connection_id === connection_id && c.server_connection.id === con.id,
    );
    const adapter = drivers[con.dbtype].open(con, connection_id, userId, dbname, adapters[found]);
    if (found === -1) adapters.push(adapter);
    else adapters[found] = adapter;
    return adapter;
  });
}

export async function find_connection(
  server_connection_id: number,
  connection_id: string,
  userId: number,
): Promise<[DbAdapter | null, string, boolean]> {
  return mutex.runExclusive<[DbAdapter | null, string, boolean]>(async () => {
    const con = await visibleConnections(userId).where("id", server_connection_id).first();
    if (!con) return [null, "Database connection disconnected", false];
    const adapter = adapters.find(
      (c) => c.connection_id === connection_id && c.server_connection.id === con.id,
    );
    if (!adapter) return [null, "Database connection disconnected", false];
    const current = drivers[con.dbtype].open(con, connection_id, userId, adapter.dbname, adapter);
    return [current, "Connection found", Boolean(con.access_control)];
  });
}
