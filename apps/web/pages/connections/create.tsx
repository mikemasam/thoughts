import { Form, Button } from "@/components/form";
import { api } from "@/api";
import ConnectionFields, { connectionSchema } from "@/components/connections/ConnectionFields";
import PageLayout from "@/components/PageLayout";
import { useNavigate } from "react-router-dom";
import { useQueryManagerState } from "@/state/ctx";
import type { UseFormReturn } from "react-hook-form";
import { useAuthState } from "@/state/auth.ctx";
import { useState } from "react";

export default function ConnectionCreatePage() {
  const man = useQueryManagerState();
  const navigate = useNavigate();
  const defaultEngine = useAuthState((s) => s.config.databases[0]);
  const [status, setStatus] = useState<{ connected: boolean; message: string; dbtype?: string }>({
    connected: false,
    message: "",
  });
  const testConnection = async (data: any) => {
    setStatus({
      connected: false,
      message: "",
    });
    const res: any = await api.post("/tools/connections/test", data);
    if (!res.success)
      return setStatus({ connected: false, message: res.message });
    return setStatus({ ...res.data, dbtype: data.dbtype });
  };
  const submit = async (data: any) => {
    if (!status.connected || status.dbtype !== data.dbtype) return testConnection(data);
    const res: any = await api.post("/tools/connections", data);
    if (!res.success) return setStatus({ connected: false, message: res.message });
    navigate("/app/connections");
    man.changed("connections");
  };
  return (
    <PageLayout title="Create Connection">
      <Form
        key={defaultEngine}
        schema={connectionSchema}
        defaultValues={{
          dbtype: defaultEngine,
          sqlitePath: "",
          name: "",
          hostname: "localhost",
          port: "0",
          dbname: "postgres",
          username: "",
          password: "",
        }}
        autoComplete="off"
        onSubmit={submit}
        onChange={() => setStatus({ connected: false, message: "" })}
        className="flex flex-col gap-4 p-4"
      >
        {(form: UseFormReturn<any>) => (
          <>
            <ConnectionFields databasePlaceholder="For postgres, keep postgres" />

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
