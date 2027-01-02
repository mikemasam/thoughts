import { create } from "zustand";
import type { QueryTabData, ResultState } from "../lib/types";
import { QueryApi } from "./QueryApi";
import { SessionApi, type NewTabProps } from "./sessions.api";
import { DateTime } from "luxon";
import { useAuthState } from "./auth.ctx";

function activeTabKey() {
  return "thoughts.activeTab." + useAuthState.getState().user?.id;
}

type ClbTabUpdate = (tab: QueryTabData) => Partial<QueryTabData>;
type QueryManagerState = {
  load: () => Promise<void>;
  status: "unset" | "ready";
  ready: Function;
  activeTabId: string;
  tabs: QueryTabData[];
  activeTab: () => QueryTabData | undefined;
  getTab: (id: string) => QueryTabData | undefined;
  updateTab: (id: string, clb: ClbTabUpdate) => void;
  updateTabSql: (id: string, sql: string) => void;
  busy: (tabId: string, status: boolean) => void;
  updateResult: (tabId: string, result: Partial<ResultState>) => void;
  clearResult: (tabId: string) => void;
  addTab: (sessionId: any) => Promise<void>;
  changedTab: (sessionId: any) => void;
  switchTab: Function;
  closeTab: Function;
  loadSessions: Function;
  initSession: (opts: NewTabProps) => Promise<string | undefined>;
  tabConnect: (tab_id: string, renew?: boolean) => Promise<boolean>;
  connectionEdited: (profile: ServerConnection) => void;
  changeRegistry: Record<string, number>;
  changed: (name: string) => void;
  theme: "light" | "dark";
  setTheme: (theme: "light" | "dark") => void;
};

interface ServerConnection {
  id: number;
  name: string;
  hostname?: string;
  username?: string;
  dbtype: string;
  dbname: string;
}

function getInitialTheme(): "light" | "dark" {
  const stored = localStorage.getItem("theme");
  if (stored === "dark" || stored === "light") return stored;
  return "dark";
}

function applyTheme(theme: "light" | "dark") {
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.classList.toggle("dark", theme === "dark");
  localStorage.setItem("theme", theme);
}

applyTheme(getInitialTheme());

async function init() {
  if (useQueryManagerState.getState().status != "unset") return;
  await Promise.all([useQueryManagerState.getState().loadSessions()]).then(
    () => {
      useQueryManagerState.getState().ready();
    },
  );
}
export const useQueryManagerState = create<QueryManagerState>((set, get) => {
  return {
    changeRegistry: {},
    status: "unset",
    activeTabId: "",
    tabs: [],
    theme: getInitialTheme(),
    load: init,
    activeTab: () => {
      const state = get();
      return state.tabs.find((t) => t.id === state.activeTabId);
    },
    getTab: (id: string) => {
      const state = get();
      return state.tabs.find((t) => t.id === id);
    },
    ready: () => {
      set((state) => ({ ...state, status: "ready" }));
    },
    setTheme: (theme) => {
      applyTheme(theme);
      set({ theme });
    },
    updateTab: (id: string, patch: ClbTabUpdate) =>
      set((state) => {
        return {
          ...state,
          tabs: state.tabs.map((tab) =>
            tab.id == id ? { ...tab, ...patch(tab) } : tab,
          ),
        };
      }),

    updateTabSql: (tabId: string, sql: string) => {
      get().updateTab(tabId, () => ({
        sql,
        last_change_sec: DateTime.now().toMillis(),
      }));
    },
    busy: (tabId: string, status: boolean) => {
      get().updateTab(tabId, (tab: QueryTabData) => ({
        ...tab,
        result: { ...tab.result, running: status },
      }));
    },
    updateResult: (tabId: string, result: any) => {
      get().updateTab(tabId, (tab: QueryTabData) => ({
        ...tab,
        result: { ...tab.result, ...result },
      }));
    },
    clearResult: (tabId: string) => {
      get().updateTab(tabId, (tab: QueryTabData) => ({
        ...tab,
        result: SessionApi.TAB_EMPTY_RESULT(),
      }));
    },
    changedTab: async (sessionId: any) => {
      if (!sessionId) return;
      const tab = await SessionApi.get_session_tab(sessionId);
      if (!tab) return;
      set((state) => {
        const _tabs = state.tabs;
        const current_index = _tabs.findIndex((t) => t.id == tab.id);
        if (current_index == -1) {
          return state;
        }
        _tabs[current_index].label = tab.label;
        return {
          ...state,
          tabs: [..._tabs],
        };
      });
      get().changed("tabs");
    },
    addTab: async (sessionId: any) => {
      if (!sessionId) return;
      const tab = await SessionApi.get_session_tab(sessionId);
      if (!tab) return;
      set((state) => {
        const _tabs = state.tabs;
        const current_index = _tabs.findIndex((t) => t.id == tab.id);
        if (current_index != -1) {
          _tabs[current_index].label = tab.label;
        }
        return {
          ...state,
          tabs: current_index != -1 ? [..._tabs] : [..._tabs, tab],
        };
      });
      get().changed("tabs");
    },
    switchTab: (id: string) => {
      localStorage.setItem(activeTabKey(), String(id));
      set(() => ({ activeTabId: id }));
      setTimeout(() => {
        document?.querySelector(`[data-tab-id="${id}"]`)?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 500);
    },

    closeTab: async (id: string) => {
      const tab = get().getTab(id);
      if (!tab) return;
      const ok = await SessionApi.update_session_tab({
        session_id: id,
        status: "ARCHIVE",
        sql: tab.sql,
      });
      if (!ok) {
        return;
      }
      const { tabs, activeTabId } = get();
      const remaining = tabs.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        localStorage.removeItem(activeTabKey());
        set({ tabs: [], activeTabId: "" });
        return;
      }
      if (activeTabId === id) {
        const idx = tabs.findIndex((t) => t.id === id);
        const fallbackTabId = idx > 0 ? tabs[idx - 1].id : remaining[0].id;
        set({ tabs: remaining });
        get().switchTab(fallbackTabId);
        return;
      }
      set({ tabs: remaining });
    },
    loadSessions: async () => {
      const _tabs = await SessionApi.get_active_session_tabs();
      const previous = localStorage.getItem(activeTabKey());
      const nextActiveId = _tabs.find(tab => String(tab.id) === previous)?.id ?? _tabs[0]?.id;
      set((state) => ({
        ...state,
        tabs: _tabs,
      }));
      get().changed("connections");
      if (nextActiveId) get().switchTab(nextActiveId);
    },
    initSession: async (opts: any) => {
      const session_tab = await SessionApi.create_session_tab(opts);
      if (!session_tab) return;
      await get().addTab(session_tab.id);
      return session_tab.id;
    },
    connectionEdited: (profile) => {
      // Keep each editor's SQL, save markers and selected network database.
      set((state) => ({
        tabs: state.tabs.map((tab) => tab.server_connection_id !== profile.id ? tab : {
          ...tab,
          server_name: profile.name,
          server_hostname: profile.hostname ?? "",
          server_username: profile.username ?? "",
          server_dbtype: profile.dbtype,
          dbname: profile.dbtype === "sqlite" ? profile.dbname : tab.dbname,
          connected: false,
          connection_id: null,
          result: SessionApi.TAB_EMPTY_RESULT(),
        }),
      }));
      get().changed(`connection-read-only:${profile.id}`);
      get().changed("connections");
    },
    tabConnect: async (tab_id: string, renew: boolean = false) => {
      const tab = get().tabs.find((t) => t.id == tab_id);
      if (!tab) return false;
      const res = await QueryApi.db_connect({
        server_connection_id: tab.server_connection_id,
        connection_id: tab.connection_id,
        dbname: tab.dbname,
        renew,
      });
      // Ignore a pending connect if an edit already invalidated its result.
      if (get().getTab(tab.id)?.result.key !== tab.result.key) return false;
      if (!res) {
        get().updateTab(tab.id, () => ({ connected: false, connection_id: null }));
        return false;
      }
      get().updateTab(tab.id, () => ({
        connection_id: res.connection_id,
        connected: true,
      }));
      return true;
    },
    changed: (name) => {
      set((state) => ({
        ...state,
        changeRegistry: { ...state.changeRegistry, [name]: Math.random() },
      }));
    },
  };
});
