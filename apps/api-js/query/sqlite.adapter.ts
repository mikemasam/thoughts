import { realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import z from "zod";
import type { ITreeParams, StreamResult } from "../types.ts";
import type {
  ConnectionInput, DbAdapter, PatchLineItem,
  SavedConnection, StreamQueryOnRaw, StreamQueryOpts,
} from "./adapter.ts";
import { quote } from "./sqlite.grid.ts";
import { run } from "./sqlite.worker.ts";

function sqlitePath(filename: string) {
  if (!isAbsolute(filename)) throw new Error("Enter an absolute SQLite file path on the server.");
  let file: string;
  try {
    file = realpathSync(filename);
  } catch {
    throw new Error("Choose an existing SQLite file the server can read.");
  }
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error("Select a SQLite file.");
  return file;
}

async function schema<T>(path: string, sql: string, values: string[] = []) {
  const result = await run({ path, readOnly: true, mode: "schema", opts: { sql, values } });
  return result.rows as T[];
}

async function checkFile(path: string) {
  await schema(path, "SELECT name FROM sqlite_schema LIMIT 1");
}

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : "SQLite operation failed";
}

export class SQLiteAdapter implements DbAdapter {
  static readonly schema = z.object({
    dbtype: z.literal("sqlite"),
    name: z.string().trim().min(2),
    dbname: z.string().trim().min(1),
  }).transform((data) => ({ ...data, hostname: "", username: "", password: "" }));

  static readonly shared = false;
  static readonly nativeReadOnly = true;

  static previewSql(table: string) {
    return `select * from ${quote(table)} limit 100`;
  }

  static aiDatabaseName() {
    return "main"; // Never forward a local path to the AI provider.
  }

  static open(con: SavedConnection, id: string, userId: number) {
    if (!userId || con.user_id !== userId) throw new Error("Connection not found");
    // Recheck the path and permissions on every operation, even after an edit.
    return new SQLiteAdapter(con, id);
  }

  static async testConnection(input: ConnectionInput) {
    try {
      await checkFile(sqlitePath(input.dbname));
      return { connected: true, message: "Connected to SQLite." };
    } catch (err) {
      return { connected: false, message: errorMessage(err) };
    }
  }

  static async prepare(input: ConnectionInput, userId: number) {
    const dbname = sqlitePath(input.dbname);
    await checkFile(dbname);
    return {
      ...input,
      dbname,
      user_id: userId,
    };
  }

  readonly dbname: string;
  private readonly path: string;
  private readonly readOnly: boolean;

  private constructor(public server_connection: SavedConnection, public connection_id: string) {
    this.dbname = server_connection.dbname;
    this.path = sqlitePath(this.dbname);
    this.readOnly = Boolean(server_connection.access_control);
  }

  async getDatabases() {
    await checkFile(this.path);
    return [{ dbname: this.dbname }];
  }

  async getSchemas() {
    return [{ schema_name: "main" }];
  }

  async getSchemaTables() {
    return schema<{ table_name: string; table_type: string }>(this.path, `
      SELECT name AS table_name, type AS table_type
      FROM sqlite_schema
      WHERE type IN ('table', 'view') AND name NOT GLOB 'sqlite_*'
      ORDER BY name
    `);
  }

  async getTableColumns({ table_name }: ITreeParams) {
    if (!table_name) return [];
    return schema<{ column_name: string; data_type: string }>(this.path, `
      SELECT name AS column_name, type AS data_type FROM pragma_table_xinfo(?)
      WHERE hidden != 1 ORDER BY cid
    `, [table_name]);
  }

  async query<T>(opts: StreamQueryOpts, onRow?: StreamQueryOnRaw): Promise<StreamResult<T>> {
    const start = performance.now();
    try {
      const result = await run({
        path: this.path, opts, mode: onRow ? "export" : "preview",
        // AI tools pass a row limit. Neither they nor downloads need write access.
        readOnly: this.readOnly || !!onRow || opts.limit !== undefined,
      }, onRow);
      return { ...result, rows: result.rows as T[], timing_ms: performance.now() - start };
    } catch (err) {
      return {
        sql: opts.sql, rows: [], fields: [], columns: [], timing_ms: performance.now() - start,
        error: true, message: errorMessage(err),
      };
    } finally {
      await onRow?.("end", null);
    }
  }

  async patch({ lines }: { lines: PatchLineItem[] }) {
    try {
      return await run({ path: this.path, readOnly: this.readOnly, lines });
    } catch (err) {
      return { status: "FAILED", changes_count: 0, changes: [], message: errorMessage(err) };
    }
  }

  async destroy() {
    // Operations close their own database handles.
  }
}
