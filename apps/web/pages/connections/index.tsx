import { api } from "../../api";
import PageLayout from "@/components/PageLayout";
import { Button } from "@/components/form";
import { Table } from "@/components/table";
import { useApi } from "@/api/useApi";
import { useNavigate } from "react-router-dom";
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
}

export default function ConnectionsPage() {
  const navigate = useNavigate();
  const connectionsApi = useApi<ServerConnectionData>("/tools/connections", { appendPages: true });
  const connections = connectionsApi.data;

  const handleDelete = async (conn: ServerConnectionData) => {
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
    <PageLayout title="Connections">
      <div className="flex min-h-[30vh] flex-col p-2">
        <Table<ServerConnectionData>
          data={connections}
          loading={connectionsApi.loading && !connections.length}
          getRowKey={(conn) => conn.id}
          emptyIcon="database"
          emptyTitle="No connections yet"
          emptyHint="Create your first connection to get started."
          columns={[
            {
              key: "name",
              header: "Name",
              render: (conn) => (
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-lg text-accent">
                    database
                  </span>
                  <span className="truncate font-medium text-text">
                    {conn.name}
                  </span>
                </span>
              ),
            },
            {
              key: "host",
              header: "Host",
              render: (conn) => conn.dbtype === "sqlite" ? "SQLite" : `${conn.hostname}:${conn.port}`,
            },
            { key: "dbname", header: "Database or file", accessor: "dbname" },
            { key: "username", header: "User", render: (conn) => conn.dbtype === "sqlite" ? "—" : conn.username },
            { key: "status", header: "Status", accessor: "status" },
          ]}
          actions={[
            {
              label: "Edit",
              icon: "edit",
              onClick: handleEdit,
            },
            {
              label: "Delete",
              icon: "delete",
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
