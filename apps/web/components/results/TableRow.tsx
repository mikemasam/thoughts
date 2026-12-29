import { useEffect, useRef, useState } from "react";
import type { ResultStateColumn, ResultStateRow } from "../../lib/types";
import { Button } from "../form";
import { useResultState } from "./result.ctx";
import CellEditor from "./CellEditor";
import { useDialog } from "@/hooks/useDialog";
import Dialog from "../form/Dialog";

interface TableRowProps {
  row: ResultStateRow;
  columns: ResultStateColumn[];
  rowIndex: number;
  selected: boolean;
}

function isNumericType(type: string) {
  return [
    "integer",
    "bigint",
    "float",
    "double",
    "numeric",
    "decimal",
    "real",
    "smallint",
  ].includes(type);
}

function formatValue(val: unknown) {
  if (val === null) return "[NULL]";
  if (val === undefined) return "[DEFAULT]";
  return String(val);
}

export default function TableRow({
  row,
  columns,
  rowIndex,
  selected,
}: TableRowProps) {
  const resultState = useResultState((a) => a);
  const baseBg = rowIndex % 2 === 0 ? "bg-surface" : "bg-row-alt";
  const is_deleted = resultState.next_deletion._map[row.___$local_key];
  return (
    <>
      <tr
        className={`cursor-pointer border-b border-border-light transition-colors ${is_deleted ? "line-through !bg-red-600" : ""} ${
          selected
            ? "bg-accent/15 ring-1 ring-inset ring-accent/30"
            : `${baseBg} hover:bg-row-hover`
        }`}
      >
        <td
          onClick={() => resultState.onSelect(row.___$local_key)}
          className={`sticky left-0 border-r italic border-border-light bg-inherit px-3 py-1.5 text-right text-xs font-medium leading-relaxed select-none w-12 transition-colors ${
            selected ? "text-accent" : "text-text-dim"
          }`}
        >
          {rowIndex + 1}
        </td>
        {columns.map((col) => {
          return <Cell key={col.name} col={col} row={row} rowIndex={rowIndex} />;
        })}
      </tr>
    </>
  );
}

function Cell({
  col,
  row,
  rowIndex,
}: {
  col: ResultStateColumn;
  row: ResultStateRow;
  rowIndex: number;
}) {
  const resultState = useResultState((a) => a);
  const is_editing = resultState.isEditing?.(row, col);
  return (
    <td
      onDoubleClick={() => resultState.editMode(rowIndex, row, col)}
      key={col.name}
      className={`text-xs border-r border-border-light transition-colors max-w-72 h-9 relative ${is_editing ? "" : "truncate"}`}
    >
      {!is_editing && <CellView row={row} col={col} />}
      {is_editing && (
        <CellEditDialogInput rowIndex={rowIndex} row={row} col={col} />
      )}
    </td>
  );
}

function CellView({
  col,
  row,
}: {
  col: ResultStateColumn;
  row: ResultStateRow;
}) {
  const val = row[col.name];
  const __changed = row.___$saved_state?.___$changes?.[col.name];
  const numeric = isNumericType(col.typename);
  const isNull = val === null || val === undefined;
  return (
    <span
      className={`px-4 py-1.5  text-nowrap leading-relaxed ${
        __changed ? "font-bold underline" : ""
      } ${
        numeric
          ? "text-right font-mono tabular-nums tracking-tight"
          : "text-left"
      } ${isNull ? "italic text-text-faint" : "text-text-secondary"}`}
    >
      {formatValue(val)}
    </span>
  );
}

function CellEditDialogInput({
  col,
  row,
  rowIndex,
}: {
  rowIndex: number;
  row: ResultStateRow;
  col: ResultStateColumn;
}) {
  const editDialog = useDialog<{ sql: string }>();
  const _val = row[col.name];
  const [value, setValue] = useState(String(_val ?? ""));
  const [lang, setLang] = useState(
    col.typename == "json" || col.typename == "jsonb" ? "json" : "text",
  );
  const resultState = useResultState((a) => a);
  useEffect(() => {
    editDialog.open();
  }, []);
  const onClose = () => {
    resultState.closeEditMode();
    editDialog.close();
  };
  const save = (next: string | null) => {
    if (next !== _val && (next === null || _val == null || next !== String(_val))) {
      resultState.onRowChange(rowIndex, col.name, next);
    }
    onClose();
  };
  const langs = ["text", "json", "sql", "number"];
  return (
    <dialog
      ref={editDialog.ref}
      onClose={onClose}
      className="fixed left-1/2 top-1/2 z-50 w-[90vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface text-text shadow-xl backdrop:bg-black/50 lg:w-[50vw]"
    >
      <CellEditor
        language={lang}
        defaultValue={value}
        onChange={(v) => setValue(v)}
      />
      <span className="flex flex-row gap-5 justify-between p-2">
        <span className="flex flex-row gap-1 justify-end">
          {langs.map((l) => (
            <Button key={l} variant="tab" onClick={() => setLang(l)} label={l} />
          ))}
        </span>
        <span className="flex flex-row gap-5 justify-end">
          <Button variant="tab" onClick={() => save(null)} label="Set NULL" />
          <Button variant="icon" onClick={() => save(value)} icon="save" title="Save cell" />
          <Button variant="icon" onClick={onClose} icon="close" title="Cancel" />
        </span>
      </span>
    </dialog>
  );
}
