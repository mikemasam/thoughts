import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/api";
import { Button, Form } from "@/components/form";
import PageLayout, { primaryAction, secondaryAction } from "@/components/PageLayout";
import ConnectionFields, { connectionSchema } from "@/components/connections/ConnectionFields";
import { useQueryManagerState } from "@/state/ctx";

type Details = z.infer<typeof connectionSchema>;
type Props = { initial: Record<string, string>; id?: number };

export default function ConnectionForm({ initial, id }: Props) {
  const navigate = useNavigate();
  const [pending, setPending] = useState<"test" | "save">();
  const [status, setStatus] = useState<{ connected: boolean; message: string }>();

  async function submit(data: Details, action: "test" | "save") {
    if (pending) return;
    setPending(action);
    try {
      if (!status?.connected || action === "test") {
        const test: any = await api.post("/tools/connections/test", { ...data, id });
        if (!test.success) return setStatus({ connected: false, message: test.message });
        setStatus(test.data);
        if (!test.data.connected || action === "test") return;
      }
      const result: any = id
        ? await api.put(`/tools/connections/${id}`, data)
        : await api.post("/tools/connections", data);
      if (!result.success) return setStatus({ connected: false, message: result.message });
      const manager = useQueryManagerState.getState();
      if (id && manager.tabs.some(tab => tab.server_connection_id === id)) {
        const saved: any = await api.get(`/tools/connections/${id}`);
        manager.connectionEdited(saved.success ? saved.data : { ...data, id });
      } else {
        manager.changed("connections");
      }
      navigate("/app/connections");
    } finally {
      setPending(undefined);
    }
  }

  return (
    <PageLayout title={id ? "Edit connection" : "New connection"}
      description={id ? "Update the details for " + initial.name + "." : "Enter your database details. Saving verifies the connection first."}
      action={<Link className="flex items-center gap-1 text-sm text-accent hover:underline" to="/app/connections">
        <span aria-hidden className="material-symbols-outlined !text-lg">arrow_back</span> All connections
      </Link>}>
      <Form schema={connectionSchema} defaultValues={initial} autoComplete="off"
        onSubmit={data => submit(data, "save")} onChange={() => setStatus(undefined)}>
        {(form: UseFormReturn<any>) => (
          <fieldset disabled={!!pending} className="min-w-0">
            <ConnectionFields originalType={id ? initial.dbtype : undefined} />
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button className={secondaryAction} icon="cable" type="button"
                onClick={form.handleSubmit(data => submit(data as Details, "test"))}>
                {pending === "test" ? "Testing…" : "Test connection"}
              </Button>
              {status && <p role={status.connected ? "status" : "alert"}
                className={`min-w-40 flex-1 break-words text-sm ${status.connected ? "text-success" : "text-error"}`}>
                {status.message}
              </p>}
              <div className="ml-auto flex items-center gap-3">
                <Button type="button" variant="ghost" className="!text-sm" onClick={() => navigate("/app/connections")}>Cancel</Button>
                <Button className={primaryAction} type="submit">
                  {pending === "save" ? "Saving…" : id ? "Save changes" : "Save connection"}
                </Button>
              </div>
            </div>
          </fieldset>
        )}
      </Form>
    </PageLayout>
  );
}
