import { Router } from "express";
import { drivers, load_connection, visibleConnections } from "../query/connection.ts";
import { type ITreeBody } from "../types.ts";

const tree_api = Router();

const actionHandles: any = {
  root: render_root,
  server: render_server,
  database: render_database,
  schemas: render_schemas,
  schema: render_schema,
  table: render_table,
};

tree_api.post("/tree", async (req, res: any) => {
  const body = req.body as ITreeBody;
  const handle = actionHandles[body.action];
  if (!handle) {
    return res.$ok({
      items: [],
    });
  }
  const [result, err] = await handle(body, (req as any).$session.user.id)
    .then((d: any) => [d, null])
    .catch((e: any) => [null, e]);
  if (err) return res.$error(err instanceof Error ? err.message : err);
  res.$ok(result);
});

async function render_root(_body: ITreeBody, userId: number) {
  const cons = await visibleConnections(userId);
  const items = cons.map((c) => ({
    key: c.id,
    type: "server",
    label: `${c.name}`,
    sublabel: `${c.dbtype == "postgres" ? "pg" : c.dbtype}`,
    params: {
      server_connection_id: c.id,
      default_connection_id: crypto.randomUUID() + "_tree",
    },
  }));
  return {
    items,
  };
}
async function render_server(body: ITreeBody, userId: number) {
  const params = body.params;
  const con = await load_connection(
    params.server_connection_id!,
    params.default_connection_id!,
    undefined,
    userId,
  );
  const results = await con.getDatabases();
  let items: any[] = [];
  if (results) {
    items = results
      .sort((a, b) => a.dbname.localeCompare(b.dbname))
      .map((r) => ({
        type: "database",
        label: `${r.dbname}`,
        sublabel: "db",
        opts: {
          new_tab: {
            server_connection_id: con.server_connection.id,
            dbname: r.dbname,
            sql: "",
          },
        },
        params: {
          ...params,
          dbname: r.dbname,
        },
      }));
  } else {
    throw "Failed to load databases";
  }
  return {
    items: items,
  };
}

async function render_database(body: ITreeBody, userId: number) {
  const params = body.params;
  const con = await load_connection(
    params.server_connection_id!,
    params.default_connection_id!,
    undefined,
    userId,
  );
  if (con.server_connection.dbtype != "postgres") {
    return render_schema(body, userId);
  }
  const items = [
    {
      type: "schemas",
      label: `schemas`,
      sublabel: "",
      opts: { secondary: true },
      params,
    },
  ];
  return {
    items: items,
  };
}
async function render_schemas(body: ITreeBody, userId: number) {
  const params = body.params;
  const con = await load_connection(
    params.server_connection_id!,
    `${params.dbname}_${params.default_connection_id}`,
    params.dbname,
    userId,
  );
  const results = await con.getSchemas();
  let items: any[] = [];
  if (results) {
    items = results.map((r) => ({
      type: "schema",
      label: `${r.schema_name}`,
      sublabel: "schema",
      params: {
        ...params,
        server_connection_id: con.server_connection.id,
        schema_name: r.schema_name,
      },
    }));
  }
  return {
    items: items,
  };
}
async function render_schema(body: ITreeBody, userId: number) {
  const labels: any = { "base table": "table" };
  const params = body.params;
  const con = await load_connection(
    params.server_connection_id!,
    `${params.dbname}_${params.default_connection_id}`,
    params.dbname,
    userId,
  );
  const results = await con.getSchemaTables(params);
  let items: any[] = [];
  if (results) {
    items = results.map((r) => ({
      type: "table",
      label: `${r.table_name}`,
      sublabel: `${labels[r.table_type.toLowerCase()] ?? r.table_type}`,
      opts: {
        new_tab: {
          server_connection_id: con.server_connection.id,
          dbname: con.dbname,
          sql: drivers[con.server_connection.dbtype].previewSql(r.table_name),
        },
      },
      params: {
        ...params,
        table_name: r.table_name,
      },
    }));
  }
  return {
    items: items,
  };
}
async function render_table(body: ITreeBody, userId: number) {
  const params = body.params;
  const con = await load_connection(
    params.server_connection_id!,
    `${params.dbname}_${params.default_connection_id}`,
    params.dbname,
    userId,
  );
  const results = await con.getTableColumns(params);
  let items: any[] = [];
  if (results) {
    items = results.map((r) => ({
      type: "column",
      label: `${r.column_name}`,
      sublabel: `${r.data_type}`,
      opts: { secondary: true },
      params: params,
    }));
  }
  return {
    items: items,
  };
}
export { tree_api };
