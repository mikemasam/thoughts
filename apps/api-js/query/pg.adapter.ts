import { Mutex, withTimeout } from "async-mutex";
import { Client, Query, type QueryResultRow } from "pg";
import {
  type StreamResult,
  type ITreeParams,
  type ServerConnection,
} from "../types.ts";
import {
  type PatchLineItem,
  type StreamQueryOpts,
  type DbAdapter,
  type StreamQueryOnRaw,
} from "./adapter.ts";
import { logger } from "../lib/logger.ts";
import db from "../db/db.ts";
import { config } from "../lib/args.ts";
export class PgAdapter implements DbAdapter {
  mutex = new Mutex();
  private client?: Client;
  public server_connection!: ServerConnection;
  public connection_id!: string;
  public dbname!: string;
  constructor(
    _server_connection: ServerConnection,
    _connection_id: string,
    _dbname: string,
  ) {
    this.server_connection = _server_connection;
    this.connection_id = _connection_id;
    this.dbname = _dbname;
  }
  async destroy(): Promise<void> {
    await this.client?.end();
  }
  public async getTableColumns(opts: ITreeParams) {
    const results = await this.internal_query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
    }>(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = '${opts.schema_name}'
    AND table_name   = '${opts.table_name}'
    ORDER BY table_name;
    `);
    if (results == null) return false;
    return results.rows;
  }
  public async getSchemaTables(opts: ITreeParams) {
    const results = await this.internal_query<{
      table_name: string;
      table_type: string;
    }>(`SELECT table_name, table_type
  FROM information_schema.tables
  WHERE table_schema = '${opts.schema_name}'
  ORDER BY table_name;`);
    if (results == null) return false;
    return results.rows;
  }
  public async getSchemas() {
    const results = await this.internal_query<{ schema_name: string }>(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT LIKE 'pg_%' AND schema_name <> 'information_schema'`,
    );
    if (results == null) return false;
    return results.rows;
  }
  public async getDatabases() {
    const sql =
      "SELECT datname as dbname FROM pg_database WHERE datistemplate = false";
    const results = await this.internal_query<{ dbname: string }>(sql);
    if (results == null) return false;
    return results.rows;
  }
  public async getClient() {
    if (this.client) return this.client;

    const con: ServerConnection = await db("server_connections")
      .where("id", this.server_connection.id)
      .first();
    if (!con) throw Error("server connection not found");
    let port = Number(con.port);
    if (!port) port = 5432;
    const params = {
      user: con.username,
      password: con.password,
      host: con.hostname,
      port: port,
      database: this.dbname,
      keepAlive: true,
      connectionTimeoutMillis: 1000 * (config.pg?.connection_timeout ?? 20),
      application_name: "Thoughts",
    };
    const { password, ...paramsLogs } = params;
    logger.debug("Connecting", paramsLogs);
    const client = new Client(params);
    client.on("error", (e) => {
      console.log("CONNECTION ERROR", e);
    });
    client.on("end", () => {
      console.log("CONNECTION END");
    });
    client.on("notification", (e) => {
      console.log("CONNECTION NOTIFICATION", e);
    });
    client.on("notice", (e) => {
      console.log("CONNECTION NOTICE", e);
    });
    const i = await client.connect();
    this.client = client;
    return this.client;
  }

  public static async testConnection(opts: {
    hostname: string;
    username: string;
    password: string;
    dbname: string;
    port?: string;
  }): Promise<{ connected: boolean; message: any }> {
    let client: Client | null = null;
    try {
      const port = Number(opts.port) || 5432;
      const params = {
        user: opts.username,
        password: opts.password,
        host: opts.hostname,
        port: port,
        database: opts.dbname,
        keepAlive: true,
        connectionTimeoutMillis: 1000 * 20,
        application_name: "Thoughts",
      };
      const { password, ...paramsLogs } = params;
      logger.debug("Testing connection", paramsLogs);
      client = new Client(params);
      await client.connect();

      const sql =
        "SELECT datname as dbname FROM pg_database WHERE datistemplate = false";
      const res = await client!.query<any>(sql);
      await client.end().catch(() => {});
      return {
        connected: true,
        message: `Connected, Found ${res.rowCount} databases`,
      };
    } catch (e: any) {
      if (client) await client.end().catch(() => {});
      let error = e.message ?? "Failed to connect";
      return { connected: false, message: error };
    }
  }

  public async query<T>(
    opts: StreamQueryOpts,
    onRow: StreamQueryOnRaw,
  ): Promise<StreamResult<T>> {
    const lock_release_fn = await this.mutex.acquire();
    const timer_start = process.hrtime.bigint();
    const MAX_ITEMS = Number(opts?.limit) || 100;
    const is_export = !!onRow;
    const result: StreamResult<T> = {
      error: false,
      columns: [],
      message: undefined,
      rows: [],
      sql: opts.sql,
      timing_ms: 0,
      fields: [],
    };
    try {
      await this.getClient();
      const query = new Query({
        text: opts.sql,
        values: opts.values,
        types: {
          getTypeParser: () => (v: any) => v,
        },
      });
      let _query_timeout: any = 0;
      const read = new Promise((reslv, _) => {
        if (result.error) {
          return reslv(null);
        }
        let max_read = 0;

        query.on("end", (completed) => {
          clearTimeout(_query_timeout);
          const statements = Array.isArray(completed) ? completed : [completed];
          for (const statement of statements) {
            if (
              statement?.rowCount != null &&
              ["INSERT", "UPDATE", "DELETE", "MERGE"].includes(statement.command)
            ) {
              result.affected_rows = (result.affected_rows ?? 0) + statement.rowCount;
            }
          }
          if (!is_export && !result.fields.length) {
            const firstResult = Array.isArray(completed)
              ? completed[0]
              : completed;
            result.fields = firstResult?.fields ?? [];
          }
          result.message = "Query completed successfully.";
          reslv(null);
        });
        query.on("error", (er: any) => {
          clearTimeout(_query_timeout);
          console.log(er);
          result.error = er;
          result.message = er.message;
          reslv(null);
        });

        query.on("row", (row, op) => {
          clearTimeout(_query_timeout);
          if (is_export) {
            onRow?.("row", row);
            return;
          }
          //console.log("new - row", max_read);
          if (max_read >= MAX_ITEMS) {
            query.removeAllListeners("row");
            return;
          }
          max_read++;
          if (!result.fields.length) result.fields = op?.fields as any;
          result.rows.push(row);
        });

        _query_timeout = setTimeout(
          () => {
            (query as any).handleError(
              new Error("Query read timeout expired"),
              (this.client as any).connection,
            );
          },
          1000 * (config.pg?.query_timeout ?? 20),
        );
        this.client!.query(query);
      });
      await read.finally(() => {
        onRow?.("end", null);
      });
    } catch (er: any) {
      logger.error("app.pg.catch.error", { error: er });
      result.error = er;
      result.message = er?.message;
    }

    const timer_end = process.hrtime.bigint();
    result.timing_ms = Number(timer_end - timer_start) / 1e6;
    lock_release_fn();

    return this.getTableModifyMetadata(result);
  }

  async getTableModifyMetadata<T>(results: StreamResult<T>) {
    const metadata = {
      single_table: false,
      table_id: null,
      schema_name: null,
      table: null,
      primary: [],
      editable: false,
    };
    const first_table_id = results.fields[0]?.tableID as any;
    metadata.single_table =
      results.fields.length > 0 &&
      results.fields.filter((f) => f.tableID != first_table_id).length == 0;

    if (metadata.single_table) {
      metadata.table_id = first_table_id;
    }

    if (results.fields.length) {
      const _types = await this.meta_get_column_types([
        ...new Set(results.fields.map((f) => f.dataTypeID)),
      ]);
      results.columns = results.fields.map((f: any) => {
        const _type =
          _types != false ? _types.find((t) => t.oid == f.dataTypeID) : null;
        return {
          name: f.name,
          typename: _type?.typename ?? "unknown",
          valid_type: !!_type,
        };
      });
    }
    if (metadata.table_id) {
      const table = (await this.meta_get_table_meta(metadata.table_id)) as any;
      if (table) {
        table.selector = `${table.schema_name}.${table.table_name}`;
        metadata.schema_name = table.schema_name;
        metadata.table = table;
      }
      metadata.primary = (await this.meta_primary_key(
        metadata.table_id,
      )) as any;
      metadata.editable =
        !!metadata.table &&
        metadata.single_table &&
        metadata.primary.length == 1;
    }
    results.metadata = metadata;
    return results;
  }

  async meta_get_table_meta(tableID: number) {
    const sql = `SELECT n.nspname as schema_name, r.relname as table_name FROM pg_catalog.pg_class r JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace WHERE r.oid = ${tableID};`;
    const res = await this.internal_query<{
      schema_name: string;
      table_name: string;
    }>(sql);
    if (!res) return false;
    return res.rows[0];
  }
  async meta_primary_key(tableID: number) {
    const sql = `SELECT a.attname, a.attnum
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_constraint con
    ON con.conrelid = a.attrelid
    AND con.contype = 'p'
    WHERE a.attrelid = ${tableID}::oid
    AND a.attnum = ANY(con.conkey);`;
    const res = await this.internal_query<{ attname: string; attnum: string }>(
      sql,
    );
    if (!res) return false;
    return res.rows;
  }
  async meta_get_column_types(
    ids: number[],
  ): Promise<false | { oid: number; typename: string }[]> {
    const sql = `SELECT oid, pg_catalog.format_type(oid, NULL) AS typename
    FROM pg_catalog.pg_type
    WHERE oid in (${ids.join(",")})
    ORDER BY oid;`;
    const res = await this.internal_query<{ oid: number; typename: string }>(
      sql,
    );
    if (!res) return false;
    return res.rows;
  }
  public async internal_query<T extends QueryResultRow>(sql: string) {
    const lock_release_fn = await this.mutex.acquire();
    try {
      await this.getClient();
      const res = await this.client!.query<T>(sql).catch((e) => {
        console.log(e);
        return null;
      });
      return res;
    } catch (e) {
      console.log(e);
    } finally {
      lock_release_fn();
    }
    return null;
  }

  public async patch(opts: { lines: PatchLineItem[] }) {
    const output: {
      changes_count: number;
      message: string;
      status: string;
      changes: any[];
    } = {
      changes_count: 0,
      message: "OK",
      status: "OK",
      changes: [],
    };
    const lock_release_fn = await this.mutex.acquire();
    let transactionClient: Client | undefined;
    try {
      const client = await this.getClient();
      await client.query("BEGIN");
      transactionClient = client;
      for (let i = 0; i < opts.lines.length; i++) {
        const line = opts.lines[i];
        if (line.action == "insert") {
          let pos = 1;
          const values = [];
          const names = [];
          const set_parts = [];
          for (let param of line.params) {
            if (param.value === undefined) {
              continue;
            }
            names.push(param.key);
            values.push(param.value);
            set_parts.push(`\$${pos}`);
            pos++;
          }
          if (pos - 1 != values.length)
            throw `Insert query failed, unexpected parameters count, found ${values.length}, while unexpected ${pos}`;
          const sql = `insert into ${line.table_selector} (${names.join(",")}) values (${set_parts.join(",")}) RETURNING *`;
          //console.log(sql);
          const res = await client.query(sql, values);
          //console.log(res);
          if (res.rowCount != 1)
            throw `Insert query failed with unexpected change row count, unexpected 1 insert, found ${res.rowCount} `;
          output.changes_count += res.rowCount;
          output.changes.push({
            local_key: line.local_key,
            row: res.rows[0],
            state: "insert",
          });
        } else if (line.action == "update") {
          const set_parts = [];
          let pos = 1;
          const values = [];
          for (let param of line.params) {
            set_parts.push(`${param.key} = \$${pos}`);
            values.push(param.value);
            pos++;
          }
          values.push(line.primary_key_value);
          if (pos != values.length)
            throw `Update query failed, unexpected parameters count, found ${values.length}, while unexpected ${pos}`;
          const sql = `update ${line.table_selector} set ${set_parts.join(",")} where ${line.primary_key} = $${pos}  RETURNING *`;
          const res = await client.query(sql, values);
          if (res.rowCount != 1)
            throw `Update query failed with unexpected change row count, unexpected 1 change, found ${res.rowCount} `;
          output.changes_count += res.rowCount;
          output.changes.push({
            local_key: line.local_key,
            row: res.rows[0],
            state: "update",
          });
        } else if (line.action == "delete") {
          let sql = `delete from ${line.table_selector} where ${line.primary_key} = $1 RETURNING *`;
          const values = [line.primary_key_value];
          const res = await client.query(sql, values);
          if (res.rowCount != 1)
            throw `Delete query failed with unexpected change row count, unexpected 1 change, found ${res.rowCount} `;
          output.changes_count += res.rowCount;
          output.changes.push({
            local_key: line.local_key,
            row: res.rows[0],
            state: "delete",
          });
        }
      }
      await client.query("COMMIT");
      output.message = `${output.changes_count} changes written`;
    } catch (e: any) {
      console.log(e);
      await transactionClient?.query("ROLLBACK").catch((rollbackError) => {
        logger.error("app.pg.patch.rollback.error", { error: rollbackError });
      });
      output.changes_count = 0;
      output.changes = [];
      output.status = "FAILED";
      output.message =
        typeof e === "string" ? e : (e?.message ?? "Save query failed");
    } finally {
      lock_release_fn();
    }
    return output;
  }
}
