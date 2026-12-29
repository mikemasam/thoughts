import { useEffect, useState } from "react";
import { useQueryManagerState } from "../../state/ctx";
import {
  get_connection_read_only,
  set_connection_read_only,
} from "../../state/connection.api";
import { Button } from "../form";
import { useNotification } from "../notification/notification.ctx";

export default function ConnectionBar({ tabId }: { tabId: string }) {
  const appState = useQueryManagerState();
  const tab = appState.getTab(tabId);
  const connectionId = tab?.server_connection_id;
  const changeKey = `connection-read-only:${connectionId}`;
  const revision = appState.changeRegistry[changeKey];
  const [readOnly, setReadOnly] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (connectionId == null) return;
    setReadOnly(null);
    let active = true;
    get_connection_read_only(connectionId)
      .then((mode) => {
        if (active) setReadOnly(mode);
      })
      .catch(() => {
        if (active) setReadOnly(null);
      });
    return () => {
      active = false;
    };
  }, [connectionId, revision]);

  const toggleReadOnly = async () => {
    if (connectionId == null || readOnly == null || saving) return;
    setSaving(true);
    try {
      setReadOnly(await set_connection_read_only(connectionId, !readOnly));
      appState.changed(changeKey);
    } catch (error) {
      useNotification.getState().error(
        error instanceof Error ? error.message : "Could not update connection mode",
      );
    } finally {
      setSaving(false);
    }
  };

  if (!tab) return null;
  const modeLabel =
    readOnly == null ? "Connection mode unavailable" : readOnly ? "Read-only" : "Read + write";
  const toggleLabel =
    readOnly == null
      ? modeLabel
      : `${modeLabel}. Switch to ${readOnly ? "read + write" : "read-only"} for all tabs using this connection.`;
  const onRennect = async () => {
    appState.updateTab(tab.id, () => ({ connected: false }));
    await appState.tabConnect(tab.id, true);
  };
  return (
    <div className="flex items-center gap-1.5">
      <div className="relative">
        <button className="flex items-center gap-2 rounded px-2.5 py-1.5 text-xs">
          <Button
            onClick={onRennect}
            variant="ghost"
            icon="autorenew"
            title="Reconnect"
          />
          <span className="rounded bg-surface-overlay px-1.5 py-0.5 text-text-dim flex flex-row items-center gap-2">
            <span
              className={`material-symbols-outlined !text-base ${tab.connected ? "text-green-600" : "text-red-700"}`}
            >
              graph_8
            </span>
            {tab.server_name}
          </span>
          <span className="rounded bg-surface-overlay px-1.5 py-0.5 text-text-dim flex flex-row items-center gap-2">
            <span
              className={`material-symbols-outlined !text-base ${tab.connected ? "text-green-600" : "text-red-700"}`}
            >
              database
            </span>
            {tab.server_dbtype === "sqlite"
              ? <span className="max-w-64 truncate" title={tab.dbname}>SQLite · {tab.dbname}</span>
              : `${tab.server_dbtype}://${tab.server_username}@${tab.server_hostname}/${tab.dbname}`}
          </span>
        </button>
      </div>
      <button
        type="button"
        onClick={toggleReadOnly}
        disabled={readOnly == null || saving}
        aria-label={toggleLabel}
        title={toggleLabel}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 ${
          readOnly
            ? "border-amber-500/30 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 dark:text-amber-400"
            : "border-border text-text-dim hover:bg-surface-hover hover:text-text"
        }`}
      >
        <span className="material-symbols-outlined !text-lg" aria-hidden="true">
          {saving ? "hourglass_top" : readOnly == null ? "lock_question" : readOnly ? "lock" : "lock_open"}
        </span>
      </button>
    </div>
  );
}
