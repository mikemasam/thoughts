import type { ChangeLine } from "../lib/types";
import { useNotification } from "../components/notification/notification.ctx";
import { api } from "../api";
import { useQueryManagerState } from "./ctx";

export class QueryApi {
  static async db_execute(opts: {
    tab_id: string;
    sql: string;
    server_connection_id: number;
    connection_id: string;
    dbname: string;
  }) {
    const res: any = await api.post("/tools/query", opts);
    const data = res?.data;
    return {
      last_status: res?.status ?? 500,
      connection_id: opts.connection_id,
      sql: opts.sql,
      rows: data?.rows ?? [],
      columns: data?.columns ?? [],
      message: data?.message ?? res?.message ?? "Query failed",
      error: data?.error ?? true,
      timing_ms: data?.timing_ms,
      affected_rows: data?.affected_rows,
      metadata: data?.metadata,
      key: Math.random().toString(),
    };
  }

  static async db_connect(opts: {
    server_connection_id: number;
    connection_id: string | null;
    dbname: string;
    renew: boolean;
  }) {
    const res: any = await api.post("/tools/connect", opts);
    const connectionId = res?.data?.connection_id;
    if (!res?.success || typeof connectionId !== "string" || !connectionId) {
      useNotification.getState().error(res?.message || "Could not connect to the database");
      return false;
    }
    return { connection_id: connectionId };
  }
  static async db_patch(opts: {
    tab_id: string;
    server_connection_id: number;
    connection_id: string | null;
    dbname: string;
    lines: ChangeLine["lines"];
  }): Promise<{
    changed: number;
    message: string;
    status: string;
    changes: any[];
  }> {
    const res: any = await api.post("/tools/patch", opts);
    if (res?.status === 503) {
      const state = useQueryManagerState.getState();
      if (state.getTab(opts.tab_id)?.connection_id === opts.connection_id) {
        state.updateTab(opts.tab_id, () => ({ connected: false, connection_id: null }));
      }
      return {
        status: "FAILED",
        message: "Connection lost. Check the saved rows before submitting changes again.",
        changed: 0,
        changes: [],
      };
    }
    const data = res?.data;
    if (!res?.success || data?.status !== "OK" || !Array.isArray(data.changes)) {
      return {
        status: "FAILED",
        message: data?.message || res?.message || "Could not save row changes",
        changes: [],
        changed: 0,
      };
    }
    return data;
  }
}
