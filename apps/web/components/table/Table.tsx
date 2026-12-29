import type { ReactNode } from "react";
import { Button } from "../form";

export interface TableColumn<T> {
  key: string;
  header: ReactNode;
  accessor?: keyof T | ((row: T) => unknown);
  render?: (row: T, index: number) => ReactNode;
  align?: "left" | "right" | "center";
  width?: string | number;
}

export interface TableAction<T> {
  label: string;
  icon?: string;
  title?: string;
  color?: "default" | "danger" | "success";
  disabled?: boolean | ((row: T) => boolean);
  hidden?: (row: T) => boolean;
  onClick: (row: T, index: number) => void;
}

export interface TableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  actions?: TableAction<T>[];
  getRowKey?: (row: T, index: number) => string | number;
  onRowClick?: (row: T, index: number) => void;
  selectedKey?: string | number | null;
  emptyIcon?: string;
  emptyTitle?: string;
  emptyHint?: string;
  loading?: boolean;
}

function resolveValue<T>(row: T, accessor?: keyof T | ((row: T) => unknown)) {
  if (!accessor) return null;
  if (typeof accessor === "function") return accessor(row);
  return row[accessor];
}

function isDisabled<T>(row: T, disabled?: boolean | ((row: T) => boolean)) {
  if (typeof disabled === "function") return disabled(row);
  return !!disabled;
}

const alignClass = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

export default function Table<T>({
  data,
  columns,
  actions = [],
  getRowKey,
  onRowClick,
  selectedKey,
  emptyIcon = "table",
  emptyTitle = "No rows",
  emptyHint,
  loading = false,
}: TableProps<T>) {
  const hasActions = actions.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface">
      <div className="min-h-0 flex-1 overflow-auto">
        <table aria-busy={loading} className="w-full border-separate border-spacing-0 text-left text-sm">
          <thead className="sticky top-0 z-10">
            <tr>
              {columns.map((col) => (
                <th
                  scope="col"
                  key={col.key}
                  style={col.width ? { width: col.width } : undefined}
                  className={`whitespace-nowrap border-b border-border bg-surface-raised px-4 py-3 text-xs font-semibold text-text-muted ${alignClass[col.align ?? "left"]}`}
                >
                  {col.header}
                </th>
              ))}
              {hasActions && (
                <th scope="col" className="sticky right-0 border-b border-border bg-surface-raised px-4 py-3 text-right text-xs font-semibold text-text-muted">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {loading
              ? [0, 1, 2].map((i) => (
                  <tr key={`skeleton-${i}`}>
                    {columns.map((col) => (
                      <td key={col.key} className="border-b border-border-light px-4 py-3">
                        <div
                          className="h-3 motion-safe:animate-pulse rounded-full bg-surface-overlay"
                          style={{ opacity: 1 - i * 0.25 }}
                        />
                      </td>
                    ))}
                    {hasActions && (
                      <td className="border-b border-border-light px-4 py-3">
                        <div className="h-3 motion-safe:animate-pulse rounded-full bg-surface-overlay" />
                      </td>
                    )}
                  </tr>
                ))
              : data.map((row, i) => {
                  const key = getRowKey ? getRowKey(row, i) : i;
                  const selected = selectedKey != null && key === selectedKey;
                  return (
                    <tr
                      key={key}
                      onClick={() => onRowClick?.(row, i)}
                      className={`group transition-colors ${
                        onRowClick ? "cursor-pointer" : ""
                      } ${
                        selected
                          ? "bg-accent/10"
                          : "hover:bg-surface-hover"
                      }`}
                    >
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className={`max-w-72 truncate border-b border-border-light px-4 py-3 text-sm text-text-secondary group-last:border-b-0 ${alignClass[col.align ?? "left"]}`}
                        >
                          {col.render
                            ? col.render(row, i)
                            : String(resolveValue(row, col.accessor) ?? "")}
                        </td>
                      ))}
                      {hasActions && (
                        <td
                          className={`sticky right-0 border-b border-border-light bg-surface px-3 py-1 text-right group-last:border-b-0 ${selected ? "bg-linear-to-r from-accent/10 to-accent/10" : "group-hover:bg-surface-hover"}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1">
                            {actions
                              .filter((a) => !a.hidden?.(row))
                              .map((action) => (
                                <Button
                                  key={action.label}
                                  variant="ghost"
                                  icon={action.icon}
                                  label={action.icon ? undefined : action.label}
                                  className={`h-7 justify-center hover:bg-surface-overlay [&>span]:!text-base ${action.icon ? "w-7" : "px-2"}`}
                                  title={action.title ?? action.label}
                                  aria-label={action.label}
                                  color={action.color ?? "default"}
                                  disabled={isDisabled(row, action.disabled)}
                                  onClick={() => action.onClick(row, i)}
                                />
                              ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
          </tbody>
        </table>

        {!loading && data.length === 0 && (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <span className="material-symbols-outlined mb-3 rounded-xl bg-surface-raised p-3 !text-2xl text-text-muted">
              {emptyIcon}
            </span>
            <p className="text-sm font-medium text-text-dim">{emptyTitle}</p>
            {emptyHint && (
              <p className="mt-1 max-w-xs text-xs text-text-faint">{emptyHint}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
