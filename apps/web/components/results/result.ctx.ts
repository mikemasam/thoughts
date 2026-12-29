import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";
import type {
  ChangeLine,
  ChangeLineParam,
  ResultState,
  ResultStateColumn,
  ResultStateRow,
} from "../../lib/types";
import { Util } from "../../lib/util";

type ResultStateStore = {
  applyChanges(changes: any[]): unknown;
  editMode: Function;
  closeEditMode: Function;
  isEditing: (row: ResultStateRow, col: ResultStateColumn) => boolean;
  isEditable: () => boolean;
  hasBinaryColumns: boolean;
  isNextDelete: (local_key: string) => boolean;
  edit: {
    $local_key: any;
    column: ResultStateColumn;
    rowIndex: number;
  } | null;
  result: ResultState;
  primaryKey?: {
    attname: string;
    attnum: number;
  };
  selection: {
    _items: string[];
    _map: Record<string, boolean>;
  };
  next_deletion: {
    _map: Record<string, boolean>;
  };
  changes: number;
  onDelete: () => void;
  onAdd: (_duplicate: boolean) => void;
  onSelect: (local_key: string) => void;
  onRowChange: (rowIndex: number, name: string, value: any) => void;
  getChangedCount: (state: ResultStateStore) => number;
  changedLines: () => ChangeLine;
  tabId: string;
};

export const resultStateStoreCache: {
  [key: string]: ReturnType<typeof createResultStateStore> | null;
} = {};

function previewValue(value: unknown) {
  if (value == null) return "NULL";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
}

export const createResultStateStore = (tabId: string, _result: ResultState, dbtype?: string) => {
  const delimiter = dbtype === "mysql" ? "`" : '"';
  const quoted = dbtype === "sqlite" || _result.metadata?.table?.selector?.startsWith(delimiter);
  const identifier = (name: string) => quoted
    ? delimiter + name.replaceAll(delimiter, delimiter + delimiter) + delimiter
    : name;
  const get_$local_key = () => {
    return Util.randomLocalUniqueKey();
  };
  function generateTableRow(r: any) {
    return {
      ...r,
      ___$local_key: get_$local_key(),
    };
  }
  const __result_copy = structuredClone(_result);
  // Binary cells contain display strings, which must never be written back as text.
  const binary = new Set(
    _result.columns.filter(({ typename }) =>
      /^(?:bytea|(?:tiny|medium|long)?blob|(?:var)?binary|bit|geometry)$/i.test(typename)
    ).map(({ name }) => name),
  );
  const generated = _result.metadata?.generated_columns ?? [];
  const readOnly = new Set([...binary, ...generated]);
  const primaryName = _result.metadata?.primary?.[0]?.attname;
  const canIdentifyRows = !!primaryName &&
    !binary.has(primaryName) &&
    _result.columns.some((col) => col.name === primaryName) &&
    !_result.columns.some((col) => col.name.startsWith("___$")) &&
    _result.rows.every((row) => row[primaryName] != null);
  const sample_row = Object.fromEntries(
    _result.columns.map(({ name }) => [name, quoted ? undefined : null]),
  );
  __result_copy.rows = __result_copy.rows.map((r) => generateTableRow(r));
  return createStore<ResultStateStore>((set, get) => ({
    tabId: tabId,
    changes: 0,
    result: __result_copy,
    primaryKey: __result_copy.metadata?.primary?.[0],
    hasBinaryColumns: binary.size > 0,
    selection: { _items: [], _map: {} },
    next_deletion: { _map: {} },
    selection_map: {},
    edit: null,
    closeEditMode: () => {
      set((state) => ({
        ...state,
        edit: null,
      }));
    },
    editMode: (
      rowIndex: number,
      row: ResultStateRow,
      col: ResultStateColumn,
    ) => {
      const state = get();
      if (!state.isEditable() || readOnly.has(col.name)) return;
      if (state.isNextDelete(row.___$local_key)) return;
      set((state) => ({
        ...state,
        edit: {
          column: col,
          $local_key: row.___$local_key,
          rowIndex,
        },
      }));
    },
    isNextDelete: (local_key: string) => get().next_deletion._map[local_key],
    isEditable: () => {
      const state = get();
      const result = state.result;
      if (!result.metadata?.editable || !result.metadata.single_table || !result.metadata.table?.selector) {
        return false;
      }
      if (result.metadata.primary?.length !== 1) {
        return false;
      }
      return canIdentifyRows;
    },
    isEditing: (row: ResultStateRow, col: ResultStateColumn) => {
      const state = get();
      if (!state.isEditable()) return false;
      if (!state.primaryKey) return false;
      if (!state.edit) return false;
      if (row.___$local_key != state.edit?.$local_key) {
        return false;
      }
      return col?.name == state.edit?.column?.name;
    },
    onSelect: (local_key: string) => {
      set((state) => {
        if (state.isNextDelete(local_key)) return state;
        let selection = state.selection;
        if (selection._items.indexOf(local_key) > -1) {
          selection._items = selection._items.filter((s) => s != local_key);
        } else {
          selection._items = [...selection._items, local_key];
        }

        selection._map = Object.values(selection._items).reduce(
          (prev, curr) => ({ ...prev, [`${curr}`]: true }),
          {},
        );
        return {
          ...state,
          selection: { ...selection },
        };
      });
    },
    onDelete: () => {
      set((state) => {
        if (!state.isEditable()) return state;
        let selection = state.selection;
        if (!selection._items.length) return state;
        const next_deletion = state.next_deletion;

        selection._items.map((t) => {
          next_deletion._map[t] = true;
        });
        const rows = state.result.rows;
        const new_rows = rows
          .map((r) => {
            if (!next_deletion._map[r.___$local_key]) {
              if (r.___$saved_state?.___$deleted)
                r.___$saved_state.___$deleted = false;
              return r;
            }
            if (!r.___$saved_state) {
              r.___$saved_state = {
                ...r,
                ___$changes: {},
                ___$changes_names: [],
              };
            }
            return {
              ...r,
              ___$saved_state: {
                ...r.___$saved_state,
                ___$deleted: true,
              },
            };
          })
          .filter(
            (r) =>
              !(
                r.___$saved_state?.___$deleted && r.___$saved_state.___$created
              ),
          );
        const new_state = {
          ...state,
          selection: { _items: [], _map: {} },
          result: {
            ...state.result,
            rows: new_rows,
          },
          next_deletion: { ...next_deletion },
        };
        new_state.changes = state.getChangedCount(new_state);
        return new_state;
      });
    },
    onAdd: (_duplicate: boolean) => {
      set((state) => {
        if (!state.isEditable() || (_duplicate && state.hasBinaryColumns)) return state;
        const rows = state.result.rows;
        let samples: Record<string, any>[] = [sample_row];
        if (_duplicate) {
          samples = rows.filter((r) => state.selection._map[r.___$local_key]);
        }

        if (!samples.length) return state;
        const primary_key = state.primaryKey;
        if (!primary_key) return state;
        const new_rows = [...rows];
        for (const _sample of samples) {
          const sample: any = structuredClone(_sample);
          sample[primary_key.attname] = undefined;
          for (const name of readOnly) sample[name] = undefined;
          sample.___$local_key = get_$local_key();
          sample.___$saved_state = {
            ___$changes: {},
            ___$changes_names: [],
            ___$created: true,
          };
          new_rows.unshift(sample);
        }
        const new_state = {
          ...state,
          selection: { _items: [], _map: {} },
          result: {
            ...state.result,
            rows: new_rows,
          },
        };
        new_state.changes = state.getChangedCount(new_state);
        return new_state;
      });
    },
    getChangedCount: (state: ResultStateStore) => {
      const changes = state.result.rows.filter(
        (r) =>
          (r.___$saved_state?.___$changes_names?.length ?? 0) > 0 ||
          r.___$saved_state?.___$deleted ||
          r.___$saved_state?.___$created,
      ).length;
      return changes;
    },
    onRowChange: (rowIndex: number, name: string, value: any) => {
      set((state) => {
        if (!state.isEditable() || readOnly.has(name)) return state;
        const rows = state.result.rows;
        const new_rows = rows.map((r, i) => {
          if (i != rowIndex) return r;
          if (r.___$saved_state?.___$deleted) return r;
          if (!r.___$saved_state?.___$created) {
            if (!r.___$saved_state) {
              r.___$saved_state = {
                ...r,
                ___$changes: {},
                ___$changes_names: [],
              };
            }
            r.___$saved_state = {
              ...r.___$saved_state,
              ___$changes: { ...r.___$saved_state.___$changes, [name]: true },
              ___$changes_names: [
                ...new Set([...r.___$saved_state.___$changes_names, name]),
              ],
            };
          }
          r[name] = value;
          return { ...r };
        });
        const new_state = {
          ...state,
          result: {
            ...state.result,
            rows: new_rows,
          },
          edit: null,
        };
        new_state.changes = state.getChangedCount(new_state);
        return new_state;
      });
    },
    changedLines: () => {
      const resultState = get();
      if (!resultState.isEditable()) {
        return { lines: [], preview_sql: "" };
      }
      const result = resultState.result;
      const table = result.metadata?.table;
      const primary_key = resultState.primaryKey;
      if (!table?.selector || !primary_key) return { lines: [], preview_sql: "" };

      const updates: ChangeLine["lines"] = [];
      const deletions: ChangeLine["lines"] = [];
      const inserts: ChangeLine["lines"] = [];
      const pk = primary_key.attname;
      for (const row of result.rows) {
        const saved = row.___$saved_state;
        if (!saved) continue;
        const base = {
          table_selector: table.selector,
          primary_key: pk,
          local_key: row.___$local_key,
        };
        if (saved.___$created) {
          const params = result.columns.map(({ name }): ChangeLineParam => {
            const value = row[name];
            return {
              key: name,
              value,
              state: value === undefined ? "default" : value === null ? "null" : "ok",
            };
          });
          const explicit = params.filter((param) => param.state !== "default");
          const names = explicit.map((param) => identifier(param.key)).join(", ");
          const values = explicit.map((param) => previewValue(param.value)).join(", ");
          const clause = explicit.length
            ? `(${names}) values (${values})`
            : dbtype === "mysql" ? "() values ()" : "default values";
          inserts.push({
            ...base,
            primary_key_value: null,
            action: "insert",
            params,
            preview_sql: `insert into ${table.selector} ${clause}`,
          });
          continue;
        }

        const key = saved[pk];
        if (key == null) continue;
        const where = `${identifier(pk)} = ${previewValue(key)}`;
        if (saved.___$deleted) {
          deletions.push({
            ...base,
            primary_key_value: key,
            action: "delete",
            params: [],
            preview_sql: `delete from ${table.selector} where ${where}`,
          });
          continue;
        }
        if (!saved.___$changes_names.length) continue;
        const params = saved.___$changes_names.map((name): ChangeLineParam => ({
          key: name,
          value: row[name],
          state: row[name] === null ? "null" : "ok",
        }));
        const assignments = params.map((param) =>
          `${identifier(param.key)} = ${previewValue(param.value)}`
        );
        updates.push({
          ...base,
          primary_key_value: key,
          action: "update",
          params,
          preview_sql: `update ${table.selector} set ${assignments.join(", ")} where ${where}`,
        });
      }
      const lines = [...updates, ...deletions, ...inserts];
      return { lines, preview_sql: lines.map((line) => line.preview_sql).join(";\n") };
    },
    applyChanges: (
      changes: {
        local_key: string;
        row: any;
        state: "insert" | "update" | "delete";
      }[],
    ) => {
      set((state) => {
        if (!state.isEditable()) return state;
        const rows = state.result.rows;

        let next_rows = [...rows];
        for (let i = 0; i < changes.length; i++) {
          const change = changes[i];
          if (change.state == "delete") {
            next_rows = next_rows.filter(
              (r) => r.___$local_key != change.local_key,
            );
          } else if (change.state == "update" || change.state == "insert") {
            next_rows = next_rows.map((r) => {
              if (r.___$local_key != change.local_key) return r;
              return {
                ...change.row,
                ___$local_key: r.___$local_key,
                ___$saved_state: {
                  ...change.row,
                  ___$changes: {},
                  ___$changes_names: [],
                },
              };
            });
          }
        }

        const new_state = {
          ...state,
          result: {
            ...state.result,
            rows: next_rows,
          },
          next_deletion: {
            _items: [],
            _map: {},
          },
          selection: { _items: [], _map: {} },
          edit: null,
        };
        new_state.changes = state.getChangedCount(new_state);
        return new_state;
      });
    },
  }));
};

export const ResultStateContext = createContext<ReturnType<
  typeof createResultStateStore
> | null>(null);

export function useResultState<T>(selector: (state: ResultStateStore) => T) {
  const store = useContext(ResultStateContext);

  if (!store) {
    throw new Error("Missing ResultStateProvider");
  }
  return useStore(store, selector);
}
