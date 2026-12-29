import { useEffect, useRef, useState } from "react";
import { useResultState } from "./result.ctx";
import { Button } from "../form";
import Dialog from "../form/Dialog";
import { useDialog } from "../../hooks/useDialog";
import ConfirmSqlChangeDialog from "./ConfirmSqlChangeDialog";
import { useQueryManagerState } from "../../state/ctx";
import { QueryApi } from "../../state/QueryApi";
import { useNotification } from "../notification/notification.ctx";
import { api } from "@/api";

export default function ResultStatusBar() {
  const confirmSqlChange = useDialog<{ sql: string }>();
  const resultState = useResultState((a) => a);
  const appState = useQueryManagerState();
  const result = resultState.result;
  const currentTab = () => {
    const tab = appState.getTab(resultState.tabId);
    if (!tab?.connected || !tab.connection_id || tab.connection_id !== result.connection_id) return;
    if (tab.result.key !== result.key) return;
    return tab;
  };
  const handleSave = () => {
    const change = resultState.changedLines();
    if (!change.lines.length) return;
    confirmSqlChange.open({
      sql: change.preview_sql,
    });
  };

  const onDownload = async () => {
    const _tab = currentTab();
    if (!_tab || !result.columns.length) return;
    const payload = {
      tab_id: _tab.id,
      sql: result.sql,
      server_connection_id: _tab.server_connection_id,
      connection_id: _tab.connection_id,
      dbname: _tab.dbname,
    };
    const res: any = await api.post("/tools/export", payload);
    if (!res?.success || !res.data?.key) {
      useNotification.getState().error(res?.message || "Could not prepare CSV download");
      return;
    }
    const link = document.createElement("a");
    link.href = `${api.defaults.baseURL}/open/tools/export?key=${encodeURIComponent(res.data.key)}`;
    link.download = "download.csv";
    link.click();
  };
  const onConfirm = async () => {
    confirmSqlChange.close();
    const tab = currentTab();
    if (!tab) {
      useNotification.getState().error("This result belongs to an earlier connection. Reload the rows before editing.");
      return;
    }
    if (tab.result.running) return;
    const changes = resultState.changedLines();
    if (!changes.lines.length) return;
    appState.busy(resultState.tabId, true);
    try {
      const res = await QueryApi.db_patch({
        tab_id: tab.id,
        server_connection_id: tab.server_connection_id,
        connection_id: tab.connection_id,
        dbname: tab.dbname,
        lines: changes.lines,
      });
      if (res.status !== "OK") {
        useNotification.getState().error(res.message);
        return;
      }
      if (!currentTab()) {
        useNotification.getState().info("Changes saved on the previous connection. Reload the rows to see them.");
        return;
      }
      resultState.applyChanges(res.changes);
      useNotification.getState().success(res.message);
    } catch {
      useNotification.getState().error("Could not save row changes");
    } finally {
      if (appState.getTab(tab.id)?.result.key === result.key) appState.busy(tab.id, false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-4 border-t text-text-muted border-border-light px-2 py-1.5 text-xs leading-relaxed dark:text-text-faint">
      <Dialog
        title="Confirm Query"
        dialogRef={confirmSqlChange.ref}
        isOpen={confirmSqlChange.isOpen}
      >
        <ConfirmSqlChangeDialog
          {...confirmSqlChange.params}
          onConfirm={onConfirm}
        />
      </Dialog>
      <div className="flex items-center gap-3 flex-1">
        {resultState.primaryKey && (
          <div className="flex items-center gap-1.5">
            <Button
              disabled={!resultState.isEditable()}
              onClick={() => resultState.onAdd(false)}
              variant="default"
              color="success"
              icon="add"
              title="Add row"
              className="!gap-1.5 !px-2.5 !py-1 !text-xs font-medium shadow-sm"
            ></Button>

            <Button
              disabled={
                !resultState.isEditable() ||
                resultState.hasBinaryColumns ||
                !resultState.selection._items.length
              }
              title={resultState.hasBinaryColumns ? "Exclude binary columns to duplicate rows" : "Duplicate selected rows"}
              onClick={() => resultState.onAdd(true)}
              variant="default"
              color="success"
              icon={"file_copy"}
              label={"Duplicate"}
              className="!gap-1.5 !px-2.5 !py-1 !text-xs font-medium shadow-sm"
            >
              {resultState.selection._items.length > 0 && (
                <span className="rounded-full bg-green-600/15 px-1.5 text-[11px] font-semibold tabular-nums leading-relaxed">
                  {resultState.selection._items.length}
                </span>
              )}
            </Button>

            <Button
              disabled={resultState.changes < 1 || !resultState.isEditable()}
              onClick={() => handleSave()}
              variant="default"
              color="success"
              icon="save"
              label="Save"
              title="Save changes"
              className="!gap-1.5 !px-2.5 !py-1 !text-xs font-medium shadow-sm"
            >
              {resultState.changes > 0 && (
                <span className="rounded-full bg-green-600/15 px-1.5 text-[11px] font-semibold tabular-nums leading-relaxed">
                  {resultState.changes}
                </span>
              )}
            </Button>
            <Button
              disabled={
                resultState.selection._items.length < 1 ||
                !resultState.isEditable()
              }
              onClick={() => resultState.onDelete()}
              variant="default"
              color="danger"
              icon="delete"
              label="Delete"
              title="Delete selected rows"
              className="!gap-1.5 !px-2.5 !py-1 !text-xs font-medium shadow-sm"
            >
              {resultState.selection._items.length > 0 && (
                <span className="rounded-full bg-red-600/10 px-1.5 text-[11px] font-semibold tabular-nums leading-relaxed">
                  {resultState.selection._items.length}
                </span>
              )}
            </Button>
          </div>
        )}

        <span className="flex-1"></span>

        <div className="flex items-center gap-1.5">
          <Button
            disabled={!currentTab() || result.last_status !== 200 || !result.columns.length}
            onClick={() => onDownload()}
            variant="default"
            color="success"
            icon="download"
            label="Download"
            title="Download CSV"
            className="!gap-1.5 !px-2.5 !py-1 !text-xs font-medium shadow-sm"
          />
        </div>

        {(result.affected_rows == null || result.rows.length > 0) && (
          <span>~ {result.rows.length} rows</span>
        )}
        {!result.error && result.affected_rows != null && (
          <span>{result.affected_rows.toLocaleString()} affected</span>
        )}
      </div>

      <StatusIndicator />
    </div>
  );
}

function StatusIndicator() {
  const resultState = useResultState((a) => a);
  const result = resultState.result;
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div ref={ref} className="relative">
      <span className="cursor-pointer" onClick={() => setOpen((p) => !p)}>
        <span
          className={`material-symbols-outlined !text-base !font-bold ${result.error ? "text-red-900" : "text-green-700"}`}
        >
          chat_info
        </span>
      </span>

      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-64 bg-surface-raised border border-border rounded shadow-md z-50 p-3 text-xs space-y-2">
          {result.message && (
            <div>
              <div className="font-semibold text-text-dim mb-1">Message</div>
              <div className="text-text-muted break-words">
                {result.message}
              </div>
            </div>
          )}
          <div className="border-t border-border pt-2 text-text-faint">
            Thoughts?
          </div>
        </div>
      )}
    </div>
  );
}
