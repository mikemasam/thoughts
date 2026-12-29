import { Mutex } from "async-mutex";
import { getMysqlTypeName } from "../helpers/db.types.helper.ts";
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
import mysql, {
  type QueryResult,
  type QueryValues,
  type ResultSetHeader,
  type ConnectionOptions,
} from "mysql2";
import { logger } from "../lib/logger.ts";
import db from "../db/db.ts";

export class MysqlAdapter implements DbAdapter {
  mutex = new Mutex();
  public client?: mysql.Connection;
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

  public async getTableColumns(opts: ITreeParams) {
    const sql = `SELECT column_name as column_name, data_type as data_type
    FROM information_schema.columns
    WHERE table_schema = '${opts.dbname}'
      AND table_name = '${opts.table_name}'
    ORDER BY ordinal_position
  `;
    const results = await this.internal_query<{
      column_name: string;
      data_type: string;
    }>(sql);
    if (results == null) return false;
    return results;
  }
  public async getSchemaTables(opts: {
    schema_name?: string;
    dbname?: string;
  }) {
    const sql = `SELECT table_name as table_name, table_type as table_type
     FROM information_schema.tables
     WHERE table_schema = '${opts.dbname}'
     ORDER BY table_name`;
    const results = await this.internal_query<{
      table_name: string;
      table_type: string;
    }>(sql);
    if (results == null) return false;
    return results;
  }
  getSchemas() {
    return [] as any;
  }
  public async getDatabases() {
    const results = await this.internal_query<{ dbname: string }>(`
    SELECT SCHEMA_NAME AS dbname
    FROM INFORMATION_SCHEMA.SCHEMATA
  `);
    if (results == null) return false;
    return results;
  }

  public async internal_query<T>(sql: string) {
    if (this.mutex.isLocked()) {
      logger.error(`mysql.adapter is locked id: ${this.connection_id}, `, sql);
      return null;
    }
    const lock_release_fn = await this.mutex.acquire();
    try {
      const client = await this.getClient();
      return await new Promise<T[]>((rslv) => {
        client.query(sql, (err, b: QueryResult) => {
          if (err) {
            logger.error("app.mysql.internal_query.error", { error: err });
            rslv(null as any);
            return;
          }
          rslv(b as T[]);
        });
      });
    } catch (e: any) {
      logger.error("app.mysql.internal_query.catch.error", { error: e });
    } finally {
      lock_release_fn();
    }
    return null;
  }
  public async getClient() {
    if (this.client) return this.client;
    const con: ServerConnection = await db("server_connections")
      .where("id", this.server_connection.id)
      .first();
    if (!con) throw Error("server connection not found");
    let port = Number(con.port);
    if (!port) port = 3306;
    const access: ConnectionOptions = {
      user: con.username,
      database: this.dbname,
      password: con.password,
      host: con.hostname,
      port: port,
      connectTimeout: 1000 * 20,
      multipleStatements: true,
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
    };
    const client = mysql.createConnection(access);
    client.on("error", (e: any) => {
      logger.error("app.mysql.client.error", { error: e });
      if (this.client === client) this.client = undefined;
    });
    await new Promise<void>((rslv, rej) => {
      client.connect((err: any) => {
        if (err) return rej(err);
        rslv();
      });
    });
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
    let client: mysql.Connection | null = null;
    try {
      const port = Number(opts.port) || 3306;
      const access: ConnectionOptions = {
        user: opts.username,
        database: opts.dbname,
        password: opts.password,
        host: opts.hostname,
        port: port,
        connectTimeout: 1000 * 20,
        multipleStatements: true,
        dateStrings: true,
        supportBigNumbers: true,
        bigNumberStrings: true,
      };
      const { password, ...accessLogs } = access;
      logger.debug("Testing connection", accessLogs);
      client = mysql.createConnection(access);
      await new Promise<void>((rslv, rej) => {
        client?.connect((err: any) => {
          if (err) return rej(err);
          rslv();
        });
      });
      const sql = `
    SELECT SCHEMA_NAME AS dbname
    FROM INFORMATION_SCHEMA.SCHEMATA
    `;
      const rows = await new Promise<any[]>((rslv, rej) => {
        client?.query(sql, (err, b: QueryResult) => {
          if (err) return rej(err);
          rslv(b as any[]);
        });
      });
      client.destroy();
      return {
        connected: true,
        message: `Connected, Found ${rows.length} databases`,
      };
    } catch (e: any) {
      console.log(e);
      if (client) client.destroy();
      const error = e?.sqlMessage ?? "Failed to connect";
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
      const query = this.client!.query(opts.sql, opts.values);
      const stream = query.stream();
      const read = new Promise((reslv, _) => {
        stream.on("result", (row: any, index?: number) => {
          // mysql2 supplies a result index for data rows, but not for OK packets.
          if (index === undefined) {
            const { affectedRows } = row as ResultSetHeader;
            if (typeof affectedRows === "number") {
              result.affected_rows = (result.affected_rows ?? 0) + affectedRows;
            }
            return;
          }
          if (is_export) {
            onRow?.("row", row);
            return;
          }
          if (result.rows.length < MAX_ITEMS) result.rows.push(row);
        });
        query.on("fields", (_fields) => {
          // mysql2 emits a field array or undefined at runtime.
          if (Array.isArray(_fields)) result.fields = _fields;
        });
        query.on("end", () => {
          reslv(null);
        });
        query.on("error", (er: any) => {
          logger.error("app.mysql.query.error", { error: er });
          result.error = er;
          result.message = er.sqlMessage;
          reslv(null);
        });

        stream.on("error", (er: any) => {
          logger.error("app.mysql.stream.error", { error: er });
          result.error = er;
          result.message = er.sqlMessage;
          reslv(null);
        });
        stream.resume();
      });
      await read.finally(() => {
        onRow?.("end", null);
      });
    } catch (er: any) {
      logger.error("app.mysql.catch.error", { error: er });
      result.error = er;
      result.message = er.message ?? "Request failed with unknown error";
    }
    const timer_end = process.hrtime.bigint();
    result.timing_ms = Number(timer_end - timer_start) / 1e6;
    if (!result.error) {
      result.message = "Query completed successfully.";
    }
    lock_release_fn();
    if (result.fields) {
      result.columns = result.fields.map((f: any) => ({
        name: f.name,
        typename: getMysqlTypeName(f.type),
      }));
    } else {
      result.columns = [];
    }
    //console.log(result.fields[0]);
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
    const first_field = results.fields?.[0] as any;
    if (results.fields) {
      metadata.single_table =
        results.fields.length > 0 &&
        results.fields.filter((f) => f.orgTable != first_field?.orgTable)
          .length == 0;
    }

    if (metadata.single_table && first_field) {
      metadata.table_id = first_field.orgTable;
      metadata.schema_name = first_field.schema;
    }

    if (results.fields?.length) {
      results.columns = results.fields.map((f: any) => {
        const typename = getMysqlTypeName(f.type);
        return {
          name: f.name,
          typename: typename,
          valid_type: !typename.startsWith("unknown("),
        };
      });
    }
    if (metadata.table_id) {
      const table = (await this.meta_get_table_meta(
        metadata.schema_name!,
        metadata.table_id,
      )) as any;
      if (table) {
        table.selector = `${table.schema_name}.${table.table_name}`;
        metadata.table = table;
      }
      metadata.primary = (await this.meta_primary_key(
        metadata.schema_name!,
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

  async meta_get_table_meta(db_name: string, table_name: string) {
    const sql = `
          SELECT
          TABLE_SCHEMA AS schema_name,
          TABLE_NAME AS table_name
          FROM information_schema.tables
          WHERE TABLE_SCHEMA = '${db_name}'
          AND TABLE_NAME = '${table_name}'
          LIMIT 1`;
    const rows = await this.internal_query<{
      schema_name: string;
      table_name: string;
    }>(sql);
    if (!rows) return null;
    return rows[0];
  }
  async meta_primary_key(db_name: string, table_name: string) {
    const sql = `
    SELECT
      k.COLUMN_NAME AS attname,
      k.ORDINAL_POSITION AS attnum
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage k
      ON tc.CONSTRAINT_NAME = k.CONSTRAINT_NAME
     AND tc.TABLE_SCHEMA = k.TABLE_SCHEMA
     AND tc.TABLE_NAME = k.TABLE_NAME
    WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
      AND tc.TABLE_SCHEMA = '${db_name}'
      AND tc.TABLE_NAME = '${table_name}'
    ORDER BY k.ORDINAL_POSITION;`;
    const rows = await this.internal_query<{
      attname: string;
      attnum: string;
    }>(sql);
    if (!rows) return [];
    return rows;
  }

  public async patch(opts: { lines: PatchLineItem[] }) {
    const output: any = {
      changes_count: 0,
      message: "OK",
      status: "OK",
      changes: [],
    };
    const lock_release_fn = await this.mutex.acquire();
    let transactionClient: ReturnType<mysql.Connection["promise"]> | undefined;
    try {
      const client = (await this.getClient()).promise();
      await client.query("START TRANSACTION");
      transactionClient = client;
      for (let i = 0; i < opts.lines.length; i++) {
        const line = opts.lines[i];
        if (line.action == "insert") {
          if (!line.primary_key)
            throw `Insert query failed, missing primary key`;
          let pos = 1;
          const values: QueryValues[] = [];
          const names = [];
          const set_parts = [];
          for (let param of line.params) {
            if (param.value === undefined) {
              continue;
            }
            names.push(param.key);
            values.push(param.value);
            set_parts.push(`?`);
            pos++;
          }
          if (pos - 1 != values.length)
            throw `Insert query failed, unexpected parameters count, found ${values.length}, while unexpected ${pos}`;
          const sql = `insert into ${line.table_selector} (${names.join(",")}) values (${set_parts.join(",")})`;
          const res: any = await client.query(sql, values);
          const affected: { affectedRows: number; insertId: number } =
            res.length ? res[0] : res;
          if (affected.affectedRows != 1)
            throw `Insert query failed with unexpected change row count, unexpected 1 insert, found ${affected.affectedRows} `;
          const pk_param = line.params.find((p) => p.key == line.primary_key);
          const pk_value = pk_param?.value ?? affected.insertId;
          if (pk_value === undefined || pk_value === null)
            throw `Insert query failed, could not determine inserted primary key value, no auto-increment id and no primary key value provided`;
          const row = await this.patch_select_row(
            client,
            line.table_selector,
            line.primary_key,
            pk_value,
          );
          if (!row) throw `Insert query failed, inserted row not found`;
          output.changes_count += affected.affectedRows;
          output.changes.push({
            local_key: line.local_key,
            row: row,
            state: "insert",
          });
        } else if (line.action == "update") {
          const set_parts = [];
          let pos = 1;
          const values: QueryValues[] = [];
          for (let param of line.params) {
            set_parts.push(`${param.key} = ?`);
            values.push(param.value);
            pos++;
          }
          values.push(line.primary_key_value);
          if (pos != values.length)
            throw `Update query failed, unexpected parameters count, found ${values.length}, while unexpected ${pos}`;
          const sql = `update ${line.table_selector} set ${set_parts.join(",")} where ${line.primary_key} = ?`;
          const res: any = await client.query(sql, values);
          const affected: { affectedRows: number } = res.length ? res[0] : res;
          if (affected.affectedRows != 1)
            throw `Update query failed with unexpected change row count, unexpected 1 change, found ${affected.affectedRows} `;
          const primaryKeyUpdate = line.params.find(
            (param) => param.key === line.primary_key,
          );
          const row = await this.patch_select_row(
            client,
            line.table_selector,
            line.primary_key as any,
            primaryKeyUpdate ? primaryKeyUpdate.value : line.primary_key_value,
          );
          if (!row) throw `Update query failed, updated row not found`;
          output.changes_count += affected.affectedRows;
          output.changes.push({
            local_key: line.local_key,
            row: row,
            state: "update",
          });
        } else if (line.action == "delete") {
          const row = await this.patch_select_row(
            client,
            line.table_selector,
            line.primary_key as any,
            line.primary_key_value,
          );
          if (!row) throw `Delete query failed, row not found`;
          const sql = `delete from ${line.table_selector} where ${line.primary_key} = ?`;
          const values = [line.primary_key_value];
          const res: any = await client.query(sql, values);
          const affected: { affectedRows: number } = res.length ? res[0] : res;
          if (affected.affectedRows != 1)
            throw `Delete query failed with unexpected change row count, unexpected 1 change, found ${affected.affectedRows} `;
          output.changes_count += affected.affectedRows;
          output.changes.push({
            local_key: line.local_key,
            row: row,
            state: "delete",
          });
        }
      }
      await client.query("COMMIT");
      output.message = `${output.changes_count} changes written`;
    } catch (e: any) {
      await transactionClient
        ?.query("ROLLBACK")
        .catch((rb_err: any) =>
          logger.error("app.mysql.patch.rollback.error", { error: rb_err }),
        );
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

  async patch_select_row(
    client: any,
    table_selector: string,
    primary_key: string,
    primary_key_value: any,
  ) {
    const sql = `select * from ${table_selector} where ${primary_key} = ? limit 1`;
    const rows = await client.query(sql, [primary_key_value]);
    const list: any[] = rows.length ? rows[0] : rows;
    return list[0] ?? null;
  }

  async destroy(): Promise<void> {
    this.client?.destroy();
  }
}
