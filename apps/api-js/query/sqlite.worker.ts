import { on, once } from "node:events";
import type { DatabaseSync } from "node:sqlite";
import { Worker, parentPort, workerData, type MessagePort } from "node:worker_threads";
import { Semaphore, withTimeout } from "async-mutex";
import type { StreamResult } from "../types.ts";
import type { PatchLineItem, StreamQueryOnRaw, StreamQueryOpts } from "./adapter.ts";
import { applyGridPatch, gridMetadata, jsonRow } from "./sqlite.grid.ts";

type Row = ReturnType<typeof jsonRow>;
type FileOptions = { path: string; readOnly: boolean };
type Query = FileOptions & { opts: StreamQueryOpts; mode: "preview" | "export" | "schema" };
type Patch = FileOptions & { lines: PatchLineItem[] };
type Result = StreamResult<Row> | ReturnType<typeof applyGridPatch>;
type Reply = { rows: Row[] } | { result: Result } | { error: string };

const slots = withTimeout(new Semaphore(4), 30_000, new Error("SQLite is busy"));

export function run(job: Query, onRow?: StreamQueryOnRaw): Promise<StreamResult<Row>>;
export function run(job: Patch): Promise<ReturnType<typeof applyGridPatch>>;
export function run(job: Query | Patch, onRow?: StreamQueryOnRaw): Promise<Result> {
  return slots.runExclusive(async () => {
    const url = new URL(import.meta.url);
    const worker = new Worker(url, {
      workerData: { sqliteJob: job },
      execArgv: url.pathname.endsWith(".ts") ? ["--experimental-transform-types"] : [],
    });
    try {
      for await (const [message] of on(worker, "message", { close: ["exit"] })) {
        const reply: Reply = message;
        if ("error" in reply) throw new Error(reply.error);
        if ("result" in reply) return reply.result;
        if (!onRow) throw new Error("Missing SQLite export handler");
        for (const row of reply.rows) await onRow("row", row);
        worker.postMessage(true);
      }
      throw new Error("SQLite worker exited without a result");
    } finally {
      await worker.terminate();
    }
  });
}

const allowedPragmas = new Set([
  "table_list", "table_info", "table_xinfo", "foreign_key_list", "index_list", "index_info",
]);
const blockedFunctions = new Set(["load_extension", "readfile", "writefile", "fts3_tokenizer"]);

async function execute(job: Query | Patch, port: MessagePort): Promise<Result> {
  // Keep other drivers usable on runtimes that lack the SQLite authorizer.
  const sqlite = process.getBuiltinModule?.("node:sqlite");
  if (!sqlite?.DatabaseSync?.prototype.setAuthorizer) {
    throw new Error("SQLite connections require Node.js 24.12 or newer.");
  }
  const { constants: c, DatabaseSync } = sqlite;
  const { path, readOnly } = job;
  const patch = "lines" in job;
  const blocked = new Set<number>([
    c.SQLITE_ATTACH, c.SQLITE_DETACH, c.SQLITE_CREATE_VTABLE, c.SQLITE_DROP_VTABLE, c.SQLITE_SAVEPOINT,
  ]);
  if (!patch) blocked.add(c.SQLITE_TRANSACTION);

  const db = new DatabaseSync(path, {
    readOnly,
    allowExtension: false,
    defensive: true,
    timeout: 2000,
    readBigInts: true,
  });
  try {
    db.exec("PRAGMA trusted_schema = OFF");
    if (readOnly) db.exec("PRAGMA query_only = ON");
    // Enforce file boundaries inside SQLite, including statements run by triggers.
    db.setAuthorizer((action, first, second) => {
      if (blocked.has(action)) return c.SQLITE_DENY;
      if (action === c.SQLITE_PRAGMA && !allowedPragmas.has(first?.toLowerCase() ?? "")) return c.SQLITE_DENY;
      if (action === c.SQLITE_FUNCTION && blockedFunctions.has(second?.toLowerCase() ?? "")) return c.SQLITE_DENY;
      return c.SQLITE_OK;
    });

    if (patch) return applyGridPatch(db, job.lines, readOnly);
    return await query(db, job, port);
  } finally {
    db.close();
  }
}

async function query(db: DatabaseSync, job: Query, port: MessagePort): Promise<StreamResult<Row>> {
  const { opts, mode } = job;
  const sql = opts.sql.trim();
  if (!sql || sql.includes("\0")) throw new Error("Invalid SQLite statement.");
  const statement = db.prepare(sql);
  if (sql.slice(statement.sourceSQL.length).trim()) {
    throw new Error("Run one SQLite statement at a time.");
  }
  const fields = statement.columns();
  const result: StreamResult<Row> = {
    sql: opts.sql,
    rows: [],
    fields,
    columns: fields.map(({ name, type }) => ({
      name, typename: type?.toLowerCase() || "text",
    })),
    timing_ms: 0,
    error: false,
    message: "Query completed successfully.",
  };
  if (!fields.length) {
    result.affected_rows = Number(statement.run(...opts.values).changes);
    return result;
  }
  const limit = Math.max(1, Math.min(opts.limit || 100, 100));
  for (const row of statement.iterate(...opts.values)) {
    result.rows.push(jsonRow(row));
    if (mode === "preview" && result.rows.length >= limit) break;
    if (mode === "export" && result.rows.length === 64) await flush();
  }
  if (mode === "export" && result.rows.length) await flush();
  if (mode === "preview") result.metadata = gridMetadata(db, fields, job.readOnly, sql);
  return result;

  // Wait for the HTTP response to drain before reading another batch.
  async function flush() {
    port.postMessage({ rows: result.rows } satisfies Reply);
    result.rows = [];
    await once(port, "message");
  }
}

if (parentPort && workerData?.sqliteJob) {
  const port = parentPort;
  execute(workerData.sqliteJob, port).then(
    (result) => port.postMessage({ result } satisfies Reply),
    (err) => port.postMessage({ error: err instanceof Error ? err.message : "SQLite operation failed" } satisfies Reply),
  );
}
