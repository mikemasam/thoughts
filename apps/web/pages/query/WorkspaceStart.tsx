import { useEffect, useState } from "react";
import { api } from "@/api";
import { Button, Form, Input } from "@/components/form";
import { connectionSchema } from "@/components/connections/ConnectionFields";
import { useQueryManagerState } from "@/state/ctx";
import { useAuthState } from "@/state/auth.ctx";
import { SessionApi } from "@/state/sessions.api";
import { primary } from "../auth/WelcomeHeroSection";
import { useNavigate } from "react-router-dom";

type Saved = { id: number; name: string; dbname: string; dbtype: string };

const sampleSql = `-- Choose Run All to see which drinks sold the most.
SELECT drinks.name, SUM(orders.quantity) AS units
FROM orders
JOIN drinks ON drinks.id = orders.drink_id
GROUP BY drinks.id, drinks.name
ORDER BY units DESC;`;

export default function WorkspaceStart() {
  const config = useAuthState(s => s.config);
  const reload = useQueryManagerState(s => s.changeRegistry.connections);
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Saved[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    api.get("/tools/connections").then((res: any) => {
      if (!active) return;
      if (res.success) setSaved(res.data.data);
      else setError(res.message);
    });
    return () => { active = false; };
  }, [reload, retry]);

  async function open(profile: Saved, sql = "") {
    const tab = await SessionApi.create_session_tab({
      server_connection_id: profile.id, dbname: profile.dbname, label: profile.name, sql,
    });
    const manager = useQueryManagerState.getState();
    manager.changed("connections");
    if (!tab) {
      setError("Connection saved. Select it to try opening a query again.");
      return;
    }
    await manager.addTab(tab.id);
    if (!manager.getTab(tab.id)) {
      setError("Could not open the query tab. Try again.");
      return;
    }
    navigate(`/app/query/${tab.id}`);
    await manager.tabConnect(tab.id);
  }

  async function connect(data: any) {
    const test: any = await api.post("/tools/connections/test", data);
    if (!test.success || !test.data.connected) {
      setError(test.data?.message || test.message);
      return;
    }
    const result: any = await api.post("/tools/connections", data);
    if (!result.success) return setError(result.message);
    await open(
      { id: result.data[0].id, name: data.name, dbname: data.dbname, dbtype: data.dbtype },
      "-- Choose Run All to see your database and user.\nSELECT current_database(), current_user;",
    );
  }

  async function sample() {
    const result: any = await api.post("/tools/connections/sample");
    if (!result.success) return setError(result.message);
    await open({ ...result.data, name: "Coffee shop", dbtype: "sqlite" }, sampleSql);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try { await action(); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-1 overflow-auto p-6 sm:p-9">
      <section className="m-auto w-full max-w-lg">
        {!saved ? (
          error ? <Button onClick={() => { setError(""); setRetry(n => n + 1); }}>Retry</Button> :
            <p role="status" className="text-sm text-text-muted">Opening workspace…</p>
        ) : saved.length ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Open a query</h1>
            <p className="mt-2 mb-6 text-sm text-text-muted">Choose a saved connection or browse tables in the sidebar.</p>
            {saved.map(profile => (
              <Button key={profile.id} className="mb-2 w-full !p-3" icon="database" disabled={busy} onClick={() => run(() => open(profile))}>
                <span className="truncate">{profile.name}</span>
                <span className="ml-auto text-xs text-text-muted">{profile.dbtype}</span>
              </Button>
            ))}
            <Button variant="ghost" icon="add" onClick={() => navigate("/app/connections/create")}>New connection</Button>
          </>
        ) : (
          <>
            <div className="mb-4 flex items-center gap-2 text-sm font-medium text-accent">
              <span className="material-symbols-outlined" aria-hidden>database</span> PostgreSQL
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">Connect your database</h1>
            <p className="mt-2 mb-6 text-sm leading-6 text-text-muted">
              Use the connection details from your database administrator or hosting provider. Your {config.appname} password stays separate.
            </p>
            <Form schema={connectionSchema}
              defaultValues={{ dbtype: "postgres", name: "My PostgreSQL", hostname: "localhost", port: "5432", dbname: "postgres", username: "", password: "" }}
              onSubmit={(data) => run(() => connect(data))} autoComplete="off">
              <fieldset disabled={busy} className="space-y-4">
                <Input name="name" label="Connection name" />
                <div className="grid grid-cols-[1fr_6rem] gap-3">
                  <Input name="hostname" label="Host" className="min-w-0" />
                  <Input name="port" label="Port" inputMode="numeric" />
                </div>
                <Input name="dbname" label="Database" />
                <Input name="username" label="Database user" placeholder="e.g. postgres" />
                <Input name="password" label="Database password" type="password" autoComplete="new-password" />
                <Button type="submit" className={primary + " w-full"} disabled={busy}>
                  {busy ? "Opening…" : "Test, save and open query"}
                </Button>
              </fieldset>
            </Form>
            <details className="mt-5 text-sm text-text-muted">
              <summary className="cursor-pointer hover:text-text">Other databases</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {config.databases.includes("mysql") && <Button disabled={busy} onClick={() => navigate("/app/connections/create?engine=mysql")}>MySQL</Button>}
                {config.sqlite && <>
                  <Button disabled={busy} onClick={() => navigate("/app/connections/create?engine=sqlite")}>Open SQLite file</Button>
                  <Button disabled={busy} onClick={() => run(sample)}>Explore a sample database</Button>
                </>}
              </div>
            </details>
          </>
        )}
        {error && <p role="alert" className="mt-4 text-sm text-error">{error}</p>}
      </section>
    </div>
  );
}
