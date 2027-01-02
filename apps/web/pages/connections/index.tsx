import { api } from "../../api";
import PageLayout, { primaryAction } from "@/components/PageLayout";
import { Button } from "@/components/form";
import { Table } from "@/components/table";
import { useApi } from "@/api/useApi";
import { Link, useNavigate } from "react-router-dom";
import { useQueryManagerState } from "@/state/ctx";
import { useNotification } from "@/components/notification/notification.ctx";

export interface ServerConnectionData {
  id: number;
  name: string;
  dbtype: "sqlite" | "postgres" | "mysql";
  hostname?: string;
  port?: number;
  dbname: string;
  username?: string;
  status: string;
  access_control: boolean;
}

export default function ConnectionsPage() {
  const navigate = useNavigate();
  const connectionsApi = useApi<ServerConnectionData>("/tools/connections", { appendPages: true });
  const connections = connectionsApi.data;

  const handleDelete = async (conn: ServerConnectionData) => {
    if (!window.confirm(`Archive “${conn.name}”? Its saved queries will be hidden. The database itself will stay intact.`)) return;
    const res = await api.delete<unknown, { success: boolean; message?: string }>(
      `/tools/connections/${conn.id}`,
    );
    if (!res.success) {
      useNotification.getState().error(res.message || "Could not archive connection");
      return;
    }
    useQueryManagerState.getState().changed("connections");
    connectionsApi.refresh();
  };

  const handleEdit = (conn: ServerConnectionData) => {
    navigate(`/app/connections/edit?id=${conn.id}`);
  };

  return (
    <PageLayout title="Connections" description="Open a query, inspect database activity or edit a saved connection."
      action={<Button icon="add" className={primaryAction} onClick={() => navigate("/app/connections/create")}>New connection</Button>}>
      <div className="flex flex-col gap-4">
        <Table<ServerConnectionData>
          data={connections}
          loading={connectionsApi.loading && !connections.length}
          getRowKey={(conn) => conn.id}
          emptyIcon="database"
          emptyTitle="No connections yet"
          emptyHint="Create your first connection to get started."
          columns={[
            {
              key: "name", header: "Connection",
              render: conn => (
                <Link to={`/app/connections/edit?id=${conn.id}`} className="flex items-center gap-3 hover:text-accent">
                  <span aria-hidden className="material-symbols-outlined rounded-lg bg-accent/10 p-2 !text-xl text-accent">database</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{conn.name}</span>
                    <span className="text-xs text-text-muted">{{postgres:"PostgreSQL",mysql:"MySQL",sqlite:"SQLite"}[conn.dbtype]}</span>
                  </span>
                </Link>
              ),
            },
            {
              key: "database", header: "Database or file",
              render: conn => <div title={conn.dbname} className="truncate">{conn.dbname}
                {conn.dbtype !== "sqlite" && <div className="truncate text-xs text-text-muted">{conn.username}@{conn.hostname}:{conn.port}</div>}
              </div>,
            },
            {
              key: "access", header: "Access",
              render: conn => <span className="text-xs text-text-muted">{conn.access_control ? "Read only" : "Read + write"}</span>,
            },
          ]}
          actions={[
            {
              label: "New query", icon: "add",
              onClick: async conn => {
                const id = await useQueryManagerState.getState().initSession({
                  server_connection_id: conn.id, dbname: conn.dbname, label: conn.name, sql: "",
                });
                if (id) navigate(`/app/query/${id}`);
                else useNotification.getState().error("Could not open a query");
              },
            },
            {
              label: "Database activity", icon: "monitoring",
              onClick: conn => navigate(`/app/activity?id=${conn.id}`),
            },
            {
              label: "Edit",
              icon: "edit",
              onClick: handleEdit,
            },
            {
              label: "Archive connection",
              icon: "archive",
              color: "danger",
              onClick: handleDelete,
            },
          ]}
        />
        {connectionsApi.error && <p role="alert">{connectionsApi.error}</p>}
        {(connectionsApi.hasMore || connectionsApi.error) && (
          <Button
            className="mt-2 self-center"
            disabled={connectionsApi.loading}
            onClick={() => connectionsApi.error ? connectionsApi.retry() : connectionsApi.nextPage()}
          >
            {connectionsApi.error ? "Retry" : connectionsApi.loading ? "Loading…" : "Load more connections"}
          </Button>
        )}
      </div>
    </PageLayout>
  );
}
