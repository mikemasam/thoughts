export interface ResultStateColumn {
  name: string;
  typename: string;
}

export type ResultStateMetadata = {
  single_table: boolean;
  generated_columns?: string[];
  table_id: number | null;
  table: null | {
    table_name: string;
    schema_name?: string;
    selector: string;
  };
  primary: {
    attname: string;
    attnum: number;
  }[];
  editable: boolean;
};
export interface ResultState {
  rows: ResultStateRow[];
  columns: ResultStateColumn[];
  running: boolean;
  message: string;
  error: string | any;
  timing_ms: number;
  affected_rows?: number;
  sql: string;
  last_status: number;
  connection_id?: string;
  metadata?: ResultStateMetadata;
  key: string;
}

export interface QueryTabData {
  last_change_sec: number;
  last_save_sec: number;
  id: string;
  label: string;
  sql: string;
  ai: {
    visible: boolean;
    messages: [];
  };
  result: ResultState;
  server_connection_id: number;
  server_username: string;
  server_hostname: string;
  server_name: string;
  server_dbtype: string;
  server_connection: {
    id: number;
    dbtype: string;
    name: string;
    hostname: string;
    port: number;
    dbname: string;
  };
  dbname: string;
  connection_id: string | null;
  connected: boolean;
}

export interface ResultStateRow {
  ___$local_key: string;
  ___$saved_state?: {
    ___$deleted?: boolean;
    ___$created?: boolean;
    ___$changes: any;
    ___$changes_names: string[];
    [key: string]: any;
  };
  [key: string]: any;
}

export interface ChangeLine {
  preview_sql: string;
  lines: {
    local_key: string;
    preview_sql: string;
    params: ChangeLineParam[];
    primary_key?: string;
    primary_key_value?: any;
    table_selector: string;
    action: string;
  }[];
}

export interface ChangeLineParam {
  key: any;
  value: any;
  state: "null" | "default" | "ok";
}
