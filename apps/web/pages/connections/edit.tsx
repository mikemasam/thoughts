import { Form, Button } from "@/components/form";
import { api } from "@/api";
import ConnectionFields, { connectionSchema } from "@/components/connections/ConnectionFields";
import PageLayout from "@/components/PageLayout";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryManagerState } from "@/state/ctx";
import { useEffect, useState } from "react";
import type { UseFormReturn } from "react-hook-form";

export default function ConnectionEditPage() {
  const man = useQueryManagerState();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editId = searchParams.get("id");
  const [initial, setInitial] = useState<any>(null);
  const [status, setStatus] = useState<{ connected: boolean; message: string; dbtype?: string }>({
    connected: false,
    message: "",
  });
  useEffect(() => {
    api.get(`/tools/connections/${editId}`).then((res: any) => {
      const item = res?.data ?? res;
      setInitial({
        dbtype: item?.dbtype ?? "postgres",
        name: item?.name ?? "",
        hostname: item?.hostname ?? "localhost",
        port: String(item?.port ?? "0"),
        dbname: item?.dbtype === "sqlite" ? "" : item?.dbname ?? "",
        sqlitePath: item?.dbtype === "sqlite" ? item.dbname : "",
        username: item?.username ?? "",
        password: item?.password ?? "",
      });
    });
  }, [editId]);

  const testConnection = async (data: any) => {
    setStatus({
      connected: false,
      message: "",
    });
    const res: any = await api.post("/tools/connections/test", { ...data, id: Number(editId) });
    if (!res.success)
      return setStatus({ connected: false, message: res.message });
    return setStatus({ ...res.data, dbtype: data.dbtype });
  };
  const submit = async (data: any) => {
    if (!status.connected || status.dbtype !== data.dbtype) return testConnection(data);
    const res: any = await api.put(`/tools/connections/${editId}`, data);
    if (!res.success) return setStatus({ connected: false, message: res.message });
    const id = Number(editId);
    if (useQueryManagerState.getState().tabs.some((tab) => tab.server_connection_id === id)) {
      // Fetch the canonical SQLite path and normalized server fields after saving.
      const saved: any = await api.get(`/tools/connections/${id}`);
      man.connectionEdited(saved.success ? saved.data : { ...data, id });
    } else {
      man.changed("connections");
    }
    navigate("/app/connections");
  };

  if (!initial) return null;

  return (
    <PageLayout title="Edit Connection">
      <Form
        schema={connectionSchema}
        defaultValues={initial}
        autoComplete="off"
        onSubmit={submit}
        onChange={() => setStatus({ connected: false, message: "" })}
        className="flex flex-col gap-4 p-4"
      >
        {(form: UseFormReturn<any>) => (
          <>
            <ConnectionFields originalType={initial.dbtype} />

            {!!status.message && (!status.dbtype || status.dbtype === form.watch("dbtype")) && (
              <div
                role={status.connected ? "status" : "alert"}
                className={`rounded-lg border px-3 py-2.5 text-sm [overflow-wrap:anywhere] ${status.connected ? "border-success/20 bg-success/10 text-text" : "border-error/20 bg-error/10 text-text"}`}
              >
                {status.message}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
              <Button
                variant="default"
                type="button"
                onClick={form.handleSubmit(testConnection)}
              >
                Test Connection
              </Button>
              <Button variant="default" type="submit">
                Save
              </Button>
            </div>
          </>
        )}
      </Form>
    </PageLayout>
  );
}
