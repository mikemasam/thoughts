import { DateTime } from "luxon";
import type { QueryTabData, ResultState } from "../lib/types";
import { api } from "../api";
import { Util } from "@/lib/util";
export type NewTabProps = {
  label?: string;
  server_connection_id: number;
  dbname: string;
  sql: string;
};
export type SessionTabChangedProps = {
  session_id: string;
  sql?: string;
  status?: string;
  label?: string;
};

export class SessionApi {
  public static async create_session_tab(
    opts: NewTabProps,
  ): Promise<QueryTabData | null> {
    const label = opts.label ?? `${opts.dbname} ${DateTime.now().toFormat("LLL dd HH:mm")}`;
    const res: any = await api.post("/tools/sessions", {
      label,
      server_connection_id: opts.server_connection_id,
      dbname: opts.dbname,
      sql: opts.sql,
    });
    if (!res.success) {
      //TODO: alert user new tab failed
      return null;
    }
    return res.data;
  }

  static async get_active_session_tabs() {
    const tabs: QueryTabData[] = [];
    const per_page = 100;
    for (let page = 1; ; page++) {
      const res: any = await api.get("/tools/sessions", {
        params: { status: "ACTIVE", page, per_page },
      });
      if (!res.success) return tabs;
      const items = res.data.data;
      for (const session of items) tabs.push(this.build_tab_from_session(session));
      if (items.length < per_page || res.data.page !== page) return tabs;
    }
  }

  static async get_session_tab(id: string) {
    const res: any = await api.get(`/tools/sessions/${id}`);
    if (!res.success) return null;
    return this.build_tab_from_session(res.data);
  }

  public static async update_session_tab(
    opts: SessionTabChangedProps,
  ): Promise<boolean> {
    const res: any = await api.put(`/tools/sessions/${opts.session_id}`, {
      sql: opts.sql,
      status: opts.status,
      label: opts.label,
    });
    if (!res.success) {
      //TODO: alert user new tab failed
    }
    return res.success;
  }

  static build_tab_from_session(session: any) {
    const millis = DateTime.now().toMillis();
    const tab: QueryTabData = {
      last_change_sec: millis,
      last_save_sec: millis,
      id: session.id,
      label: session.label,
      server_connection_id: Number(session.server_connection_id),
      server_connection: session.server_connection,
      server_username: session.server_username,
      server_hostname: session.server_hostname,
      server_name: session.server_name,
      server_dbtype: session.server_dbtype,
      dbname: session.dbname,
      sql: session.sql ?? "",
      result: this.TAB_EMPTY_RESULT(),
      connection_id: null,
      connected: false,
      ai: {
        visible: false,
        messages: []
      }
    };
    return tab;
  }

  static TAB_EMPTY_RESULT(): ResultState {
    return {
      error: false,
      sql: "",
      rows: [],
      columns: [],
      running: false,
      message: "",
      timing_ms: 0,
      last_status: 0,
      key: Util.randomLocalUniqueKey(),
      metadata: {
        editable: false,
        primary: [],
        single_table: false,
        table_id: null,
        table: null,
      },
    };
  }
}
