import { useEffect, useRef } from "react";
import { useQueryManagerState } from "../../state/ctx";
import { SessionApi } from "../../state/sessions.api";
import { DateTime } from "luxon";
import { logger } from "../../lib/logger";

const MIN_MILLIS_TIMEOUT = 1000 * 5;
export default function QueryTabAutoSave() {
  const appState = useQueryManagerState();
  const tab = appState.activeTab();
  const wait_id = useRef<any>(-1);

  const findOldTabId = (): string | undefined => {
    const OLD_ENOUGH = DateTime.now().toMillis();
    const _tab: string | undefined = useQueryManagerState
      .getState()
      .tabs.filter((t) => {
        return (
          t.last_save_sec < t.last_change_sec &&
          OLD_ENOUGH - t.last_change_sec > MIN_MILLIS_TIMEOUT
        );
      })
      .map((t): string => t.id)[0];
    return _tab;
  };

  const saveNow = (tabId: string | undefined) => {
    if (!tabId) return;
    logger.log(`Tab: Changed ${tabId} `);
    const _tab = useQueryManagerState.getState().getTab(tabId);
    if (!_tab) return;
    if (_tab.last_save_sec >= _tab.last_change_sec) {
      return;
    }
    SessionApi.update_session_tab({
      session_id: _tab.id,
      sql: _tab.sql,
    }).then((_changed) => {
      logger.log(`Tab: Saved ${tabId}`);
      if (!_changed) return;
      useQueryManagerState.getState().updateTab(_tab.id, () => ({
        last_save_sec: DateTime.now().toMillis(),
      }));
    });
  };

  useEffect(() => {
    const lastTabActiveId = appState.activeTabId;
    return () => {
      saveNow(lastTabActiveId);
    };
  }, [appState.activeTabId]);
  useEffect(() => {
    wait_id.current = setTimeout(() => {
      saveNow(findOldTabId());
    }, MIN_MILLIS_TIMEOUT);
    return () => clearTimeout(wait_id.current);
  }, [tab?.sql, appState.activeTabId]);
  return null;
}
