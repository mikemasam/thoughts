import type { DatabaseSync, SQLOutputValue, StatementColumnMetadata } from "node:sqlite";
import type { PatchLineItem } from "./adapter.ts";
import type { StreamResultMetadata } from "../types.ts";

export function quote(name: string) {
  return '"' + name.replaceAll('"', '""') + '"';
}

// Resolve identifiers against SQLite itself before generating any write statement.
function gridTable(db: DatabaseSync, name: string) {
  const table = db.prepare(`
    SELECT name FROM pragma_table_list
    WHERE schema = 'main' AND type = 'table' AND name = ? AND name NOT GLOB 'sqlite_*'
  `).get(name);
  if (!table) return;
  const columns = db.prepare(`
    SELECT cid, name, pk, hidden, type FROM pragma_table_xinfo(?, 'main')
  `).all(name);
  const primary = columns.filter((col) => Number(col.pk) > 0);
  if (primary.length !== 1 || String(primary[0].type).toUpperCase() === "BLOB") return;
  const writable = new Set(
    columns.filter((col) => !Number(col.hidden)).map((col) => String(col.name)),
  );
  return {
    selector: quote(name),
    writable,
    primary: { attname: String(primary[0].name), attnum: Number(primary[0].cid) + 1 },
  };
}

// Column provenance alone cannot distinguish a self-join, view or compound SELECT.
function simpleSelect(sql: string, table: string) {
  if (!/^\s*select\s/i.test(sql)) return false;
  const source = /\sfrom\s+(?:main\s*\.\s*)?("(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]|[\w$]+)([\s\S]*)$/i.exec(sql);
  if (!source) return false;
  const [, name, tail] = source;
  const names = [table, quote(table), "`" + table + "`", "[" + table + "]"];
  if (!names.some((candidate) => candidate.toLowerCase() === name.toLowerCase())) return false;
  if (!/^\s*(?:;?$|(?:where|order\s+by|limit)\b)/i.test(tail)) return false;
  return !/\b(?:select|join|union|intersect|except)\b/i.test(tail);
}

export function gridMetadata(
  db: DatabaseSync,
  fields: StatementColumnMetadata[],
  readOnly: boolean,
  sql: string,
): StreamResultMetadata | undefined {
  const name = fields[0]?.table;
  if (readOnly || !name || !simpleSelect(sql, name)) return;
  if (fields.some((f) => f.database !== "main" || f.table !== name || f.column !== f.name)) return;
  const names = new Set(fields.map((f) => f.name));
  if (names.size !== fields.length) return;
  const table = gridTable(db, name);
  if (!table || !names.has(table.primary.attname)) return;
  if (fields.some((f) => !table.writable.has(f.name))) return;
  return {
    single_table: true,
    table_id: null,
    table: { selector: table.selector, table_name: name, schema_name: "main" },
    primary: [table.primary],
    editable: true,
  };
}

function jsonValue(value: SQLOutputValue) {
  if (typeof value === "bigint") {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : String(value);
  }
  if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
  return value;
}

export function jsonRow(row: Record<string, SQLOutputValue>) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, jsonValue(value)]));
}

function bindValue(value: unknown): string | number | null {
  if (value === null || typeof value === "string") return value;
  if (typeof value === "boolean") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error("Invalid SQLite cell value");
}

function changeRow(
  db: DatabaseSync,
  table: NonNullable<ReturnType<typeof gridTable>>,
  line: PatchLineItem,
) {
  if (typeof line.local_key !== "string" || !line.local_key || !Array.isArray(line.params)) {
    throw new Error("Invalid SQLite row change");
  }

  const columns: string[] = [];
  const values: (string | number | null)[] = [];
  for (const { key, value } of line.params) {
    if (!table.writable.has(key) || columns.includes(quote(key))) {
      throw new Error("Invalid or duplicate column");
    }
    if (line.action === "insert" && value === undefined) continue;
    columns.push(quote(key));
    values.push(bindValue(value));
  }

  const target = "main." + table.selector;
  let sql: string;
  if (line.action === "insert") {
    const cells = columns.length
      ? `(${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
      : "DEFAULT VALUES";
    sql = `INSERT INTO ${target} ${cells}`;
  } else {
    if (line.primary_key_value == null) throw new Error("Primary key value required");
    const where = `WHERE ${quote(table.primary.attname)} = ?`;
    values.push(bindValue(line.primary_key_value));
    if (line.action === "update" && columns.length) {
      const assignments = columns.map((column) => column + " = ?").join(", ");
      sql = `UPDATE ${target} SET ${assignments} ${where}`;
    } else if (line.action === "delete" && !columns.length) {
      sql = `DELETE FROM ${target} ${where}`;
    } else {
      throw new Error("Invalid SQLite operation");
    }
  }

  const rows = db.prepare(sql + " RETURNING *").all(...values);
  if (rows.length !== 1) throw new Error("Expected one changed row. Refresh and try again.");
  return { local_key: line.local_key, row: jsonRow(rows[0]), state: line.action };
}

export function applyGridPatch(db: DatabaseSync, lines: PatchLineItem[], readOnly: boolean) {
  if (readOnly) throw new Error("This connection is read-only");
  if (!Array.isArray(lines) || !lines.length) throw new Error("No rows to save");
  const selector = lines[0].table_selector;
  const name = /^"(?:[^"]|"")*"$/.test(selector)
    ? selector.slice(1, -1).replaceAll('""', '"')
    : selector;

  db.exec("BEGIN IMMEDIATE");
  try {
    const table = gridTable(db, name);
    if (!table) throw new Error("Expected a main table with a single primary key");
    const changes = lines.map((line) => {
      if (line.table_selector !== selector || line.primary_key !== table.primary.attname) {
        throw new Error("Table or primary key mismatch");
      }
      return changeRow(db, table, line);
    });
    db.exec("COMMIT");
    return { changes, changes_count: changes.length, status: "OK", message: `${changes.length} changes written` };
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
