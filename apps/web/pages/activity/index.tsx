import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "@/api";
import { Button } from "@/components/form";
import PageLayout, { secondaryAction } from "@/components/PageLayout";
import { useQueryManagerState } from "@/state/ctx";

interface Server {
  key: number;
  label: string;
  sublabel: string;
}
interface Snapshot {
  database: string;
  columns: { name: string }[];
  rows: Record<string, string | number | boolean | null>[];
  truncated: boolean;
}

const sections = {
  overview: "Overview", statistics: "Statistics", queries: "Running queries",
  sessions: "Sessions", statements: "Frequent SQL", objects: "Schema",
};

type Section = keyof typeof sections;

const descriptions = {
  overview: "Server and database details for the current connection.",
  statistics: "Cumulative database counters since the last statistics reset.",
  queries: "Active queries in this database, excluding this monitor. Visibility depends on your database permissions.",
  sessions: "Sessions in this database, including idle connections. Restricted fields may be blank.",
  statements: "Most frequently executed statements in this database. Requires statement statistics and permission to read them.",
  objects: "Tables, views, triggers and indexes in this file.",
};

export default function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const active = useQueryManagerState(s => s.activeTab());
  const revision = useQueryManagerState(s => s.changeRegistry.connections);
  const [servers, setServers] = useState<Server[]>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    setError("");
    api.post("/tools/tree", {action:"root"}).then((res: any) => {
      if (!current) return;
      if (!res.success) setError(res.message);
      else setServers(res.data.items);
    });
    return () => { current = false; };
  }, [revision, retry]);

  const requested = params.get("id");
  const server = servers?.find(s => s.key === Number(requested ?? active?.server_connection_id))
    ?? (requested ? undefined : servers?.[0]);
  const dbname = params.get("db") || (!requested && server?.key === active?.server_connection_id ? active?.dbname : undefined);
  const sqlite = server?.sublabel === "sqlite";
  const tabs: Section[] = sqlite ? ["overview", "objects"] : ["overview", "statistics", "queries", "sessions", "statements"];
  const section = tabs.find(key => key === params.get("section")) ?? "overview";

  return (
    <PageLayout title="Database activity"
      description="Read-only snapshots using your saved database credentials."
      action={servers?.length ? (
        <select aria-label="Connection" value={server?.key ?? ""} onChange={e => setParams({id:e.target.value})}
          className="w-full max-w-xs rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm">
          {!server && <option disabled value="">Select a connection</option>}
          {servers.map(s => <option key={s.key} value={s.key}>{s.label} · {s.sublabel === "pg" ? "PostgreSQL" : s.sublabel === "mysql" ? "MySQL" : "SQLite"}</option>)}
        </select>
      ) : null}>
      {error ? <div role="alert" className="space-y-3 text-sm text-error">{error}<Button onClick={() => setRetry(n => n + 1)}>Retry</Button></div> :
       !servers ? <div className="h-32 animate-pulse rounded-xl bg-surface-raised" /> :
       !server ? <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm">
         {servers.length ? "Select an available connection above." : <Link to="/app/connections/create" className="text-accent hover:underline">Create your first connection</Link>}
       </div> : (
        <>
          <nav aria-label="Activity section" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border">
            {tabs.map(key => (
              <button key={key} aria-current={key === section ? "page" : undefined}
                onClick={() => setParams({id:String(server.key), ...(dbname && !sqlite ? {db:dbname} : {}), section:key})}
                className={`shrink-0 cursor-pointer rounded-t-lg border-b-2 px-3 py-2.5 text-sm font-medium ${section === key ? "border-accent bg-accent/10 text-accent" : "border-transparent text-text-muted hover:bg-surface-raised"}`}>
                {sections[key]}
              </button>
            ))}
          </nav>
          <Details key={JSON.stringify([server.key,dbname,section])} server={server} dbname={dbname} section={section} />
        </>
      )}
    </PageLayout>
  );
}

function Details({server, dbname, section}: {server:Server; dbname?:string; section:Section}) {
  const [data, setData] = useState<Snapshot>();
  const [time, setTime] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const pg = server.sublabel === "pg";
  const sqlite = server.sublabel === "sqlite";
  let description = descriptions[section];
  if (sqlite && section === "overview") description = "SQLite runs in process. Server sessions are unavailable.";
  if (!pg && section === "statistics") description = "Global MySQL counters for the entire server.";
  if (pg && section === "statements") description = "Queries ranked by calls. Requires the pg_stat_statements extension in this database.";

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api.get(`/tools/connections/${server.key}/activity`, {
      params:{section, dbname:sqlite ? undefined : dbname}, signal:controller.signal,
    }).then((res: any) => {
      if (controller.signal.aborted) return;
      if (res.success) {
        setData(res.data);
        setTime(new Date().toLocaleTimeString());
      } else setError(res.message);
      setLoading(false);
    });
    return () => controller.abort();
  }, [server.key, dbname, sqlite, section, tick]);

  const summary = section === "overview" || (pg && section === "statistics");
  return (
    <section aria-busy={loading}>
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex items-center gap-2 text-sm font-medium">
            <span aria-hidden className="material-symbols-outlined !text-lg text-accent">database</span>
            <span className="break-all">{data?.database ?? dbname ?? server.label}</span>
          </div>
          <p className="mt-2 text-sm text-text-muted">{description}</p>
        </div>
        <div className="flex items-center gap-3">
          {time && <span className="text-xs text-text-muted">Updated {time}</span>}
          <Button icon="refresh" className={secondaryAction} disabled={loading} onClick={() => setTick(n => n + 1)}>
            {loading ? "Loading…" : error ? "Retry" : "Refresh"}
          </Button>
        </div>
      </div>
      {error && <div role="alert" className="mb-4 rounded-xl border border-error/30 bg-error/5 p-4 text-sm">
        <p className="font-medium">{sections[section]} unavailable{data && " · Showing the previous snapshot"}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-text-muted">{error}</p>
      </div>}
      {!data && loading && <div className="h-48 animate-pulse rounded-xl bg-surface-raised" />}
      {data && (!data.rows.length ? (
        <p className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-text-muted">
          {section === "queries" ? "No running queries visible at this moment." : "No entries visible for this connection."}
        </p>
      ) : summary ? (
        <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border @lg:grid-cols-2 @4xl:grid-cols-3">
          {data.columns.map(({name}) => (
            <div key={name} className="min-w-0 bg-surface-raised p-5">
              <dt className="text-xs text-text-muted first-letter:uppercase">{name.replaceAll("_"," ")}</dt>
              <dd className="mt-2 break-words font-medium tabular-nums">{String(data.rows[0][name] ?? "—")}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-surface-raised text-xs text-text-muted">
              <tr>{data.columns.map(({name}) => <th className="whitespace-nowrap p-3 capitalize" key={name}>{name.replaceAll("_"," ")}</th>)}</tr>
            </thead>
            <tbody>{data.rows.map((row,i) => (
              <tr key={i} className="border-t border-border align-top hover:bg-surface-raised">
                {data.columns.map(({name}) => {
                  const value = String(row[name] ?? "—");
                  return <td key={name} className="whitespace-nowrap p-3 tabular-nums">
                    {value.length > 100 ? <details className="w-96 whitespace-pre-wrap break-words font-mono text-xs leading-5"><summary className="cursor-pointer text-accent">{value.slice(0,90)}…</summary>{value}</details> : value}
                  </td>;
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      {data?.truncated && <p className="mt-3 text-xs text-text-muted">Showing the first {data.rows.length} rows.</p>}
    </section>
  );
}
