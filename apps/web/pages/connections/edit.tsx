import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/api";
import PageLayout from "@/components/PageLayout";
import { Button } from "@/components/form";
import ConnectionForm from "./ConnectionForm";
import type { ServerConnectionData } from ".";

export default function ConnectionEditPage() {
  const [params] = useSearchParams();
  const id = Number(params.get("id"));
  const [item, setItem] = useState<ServerConnectionData>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setError("");
    setItem(undefined);
    api.get(`/tools/connections/${id}`).then((res: any) => {
      if (!active) return;
      if (res.success) setItem(res.data);
      else setError(res.message);
    });
    return () => { active = false; };
  }, [id, retry]);

  if (!item || item.id !== id) return (
    <PageLayout title="Edit connection">
      {error ? <div role="alert" className="space-y-3 text-sm text-error">
        <p>{error}</p><Button onClick={() => setRetry(n => n + 1)}>Retry</Button>
      </div> : <div role="status" aria-label="Loading connection" className="h-60 animate-pulse rounded-xl bg-surface-raised" />}
    </PageLayout>
  );

  return <ConnectionForm key={id} id={id} initial={{
    dbtype: item.dbtype, name: item.name, hostname: item.hostname ?? "localhost",
    port: String(item.port || ""), dbname: item.dbtype === "sqlite" ? "" : item.dbname,
    sqlitePath: item.dbtype === "sqlite" ? item.dbname : "",
    username: item.username ?? "", password: "",
  }} />;
}
