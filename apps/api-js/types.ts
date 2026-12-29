export type ServerConnection = {
  id: number;
  dbtype: "postgres" | "mysql" | "sqlite";
  name: string;
  hostname: string;
  port: string;
  dbname: string;
  username: string;
  password: string;
};

export type ITreeParams = {
  schema_name?: string;
  dbname?: string;
  server_connection_id?: number;
  default_connection_id?: string;
  table_name?: string;
};

export type ITreeBody = {
  action: string;
  params: ITreeParams;
};

type StreamResultColumnInfo = {
  name: string;
  typename: string;
};

export type StreamResultRow<T> = T;
export type StreamResultMetadata = {
  single_table: boolean;
  table_id: number | null;
  table: { schema_name: string; table_name: string; selector: string } | null;
  primary: {
    attname: string;
    attnum: number;
  }[];
  editable: boolean;
};
export type StreamResult<T> = {
  columns: StreamResultColumnInfo[];
  fields: any[];
  rows: StreamResultRow<T>[];
  sql: string;
  message: string | undefined;
  error: any;
  timing_ms: number;
  affected_rows?: number;
  metadata?: StreamResultMetadata;
};

export type User = {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  status: string;
  umk: string;
};
