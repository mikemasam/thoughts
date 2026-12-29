import { useQueryManagerState } from "@/state/ctx";
import { QueryApi } from "@/state/QueryApi";

export const runSqlQuery = async (tabId: string, sql?: string) => {
  if (!sql?.trim()) return;
  const appState = useQueryManagerState.getState();
  const initial = appState.getTab(tabId);
  if (!initial || initial.result.running) return;

  appState.busy(tabId, true);
  try {
    if (!initial.connected && !(await appState.tabConnect(tabId))) return;
    const tab = appState.getTab(tabId);
    if (!tab?.connected || !tab.connection_id || tab.result.key !== initial.result.key) return;
    const result = await QueryApi.db_execute({
      tab_id: tabId,
      sql,
      server_connection_id: tab.server_connection_id,
      connection_id: tab.connection_id,
      dbname: tab.dbname,
    });
    appState.changed(`query-history:${tabId}`);
    const current = appState.getTab(tabId);
    if (!current?.connected || current.connection_id !== tab.connection_id || current.result.key !== tab.result.key) return;
    if (result.last_status === 503) {
      // The server may have executed the SQL before disconnecting. Never replay it.
      appState.updateTab(tabId, () => ({ connected: false, connection_id: null }));
    }
    appState.updateResult(tabId, { ...result, running: false });
  } finally {
    if (appState.getTab(tabId)?.result.key === initial.result.key) {
      appState.busy(tabId, false);
    }
  }
};
