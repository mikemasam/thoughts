import {
  type StreamResult,
  type ITreeParams,
  type ServerConnection,
} from "../types.ts";

export type SavedConnection = ServerConnection & {
  access_control: boolean | number;
  user_id: number | null;
  status: string;
};

export type ConnectionInput = Omit<ServerConnection, "id" | "port"> & { port?: string };
export type CurrentConnection = Pick<ServerConnection, "dbtype" | "dbname">;

export type StreamQueryOpts = {
  sql: string;
  values: any[];
  limit?: number;
};
export type StreamQueryOnRaw = (action: "row" | "end", item: any) => void;
export type PatchLineItem = {
  local_key: string;
  params: { key: string; value: string }[];
  primary_key?: string;
  primary_key_value?: any;
  table_selector: string;
  action: "update" | "insert" | "delete";
};
export interface DbAdapter {
  server_connection: ServerConnection;
  connection_id: string;
  dbname: string;
  query<T>(
    opts: StreamQueryOpts,
    onRow?: StreamQueryOnRaw,
  ): Promise<StreamResult<T>>;
  getDatabases(): Promise<
    | false
    | {
        dbname: string;
      }[]
  >;
  getSchemas(): Promise<
    | false
    | {
        schema_name: string;
      }[]
  >;
  getSchemaTables(opts: ITreeParams): Promise<
    | false
    | {
        table_name: string;
        table_type: string;
      }[]
  >;
  getTableColumns(opts: ITreeParams): Promise<
    | false
    | {
        column_name: string;
        data_type: string;
        is_nullable?: string;
      }[]
  >;

  patch(opts: {
    lines: {
      params: any[];
      primary_key?: string;
      primary_key_value?: any;
      table_selector: string;
      action: string;
    }[];
  }): Promise<{
    changes_count: number;
    message: string;
    status: string;
    changes: any[];
  }>;

  destroy(): Promise<void>;
}
