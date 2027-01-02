import { useApi } from "@/api/useApi";
import { Button } from "@/components/form";
import PageLayout, { primaryAction } from "@/components/PageLayout";
import { useQueryManagerState } from "@/state/ctx";
import { SessionApi } from "@/state/sessions.api";
import { Editor } from "@monaco-editor/react";
import { DateTime } from "luxon";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

interface Session {
  id: string;
  label: string;
  dbname: string;
  sql: string;
  server_name: string;
  updated_at: string;
  status: string;
}

export default function SessionsPage() {
  const api = useApi<Session>("/tools/sessions", { appendPages: true });
  const [id, select] = useState<string>();
  const selected = api.data.find(item => item.id === id) ?? api.data[0];
  return (
    <PageLayout title="Saved queries" description="Search your saved tabs by name or SQL and reopen them in the editor.">
      <div className="grid flex-1 overflow-hidden rounded-xl border border-border @3xl:grid-cols-[minmax(14rem,32%)_1fr]">
        <div className="flex min-w-0 flex-col border-b border-border bg-surface-raised/50 @3xl:border-b-0 @3xl:border-r">
          <label className="m-3 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 focus-within:border-accent">
            <span aria-hidden className="material-symbols-outlined !text-lg text-text-muted">search</span>
            <input type="search" aria-label="Search saved queries" placeholder="Search queries" onChange={e => api.slow({filter:e.target.value})}
              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" />
          </label>
          <div className="max-h-60 space-y-1 overflow-y-auto px-2 pb-3 @3xl:max-h-[calc(100vh-20rem)] @3xl:min-h-60">
            {api.data.map(tab => (
              <button key={tab.id} aria-pressed={tab.id === selected.id} onClick={() => select(tab.id)}
                className={`block w-full cursor-pointer rounded-lg px-3 py-3 text-left ${tab.id === selected.id ? "bg-accent/10 text-accent" : "hover:bg-surface-overlay"}`}>
                <span className="block truncate text-sm font-medium">{tab.label}</span>
                <span className="mt-1 flex justify-between gap-2 text-xs text-text-muted">
                  <span className="truncate">{tab.server_name}</span>
                  <span className="shrink-0">{DateTime.fromSQL(tab.updated_at, {zone:"utc"}).toRelative()}</span>
                </span>
              </button>
            ))}
            {api.loading && <div className="h-14 animate-pulse rounded-lg bg-surface-overlay" />}
            {api.error && <p role="alert" className="p-2 text-sm text-error">{api.error}</p>}
            {(api.hasMore || api.error) && (
              <Button className="mx-auto" disabled={api.loading} onClick={() => api.error ? api.retry() : api.nextPage()}>
                {api.error ? "Retry" : "Load more queries"}
              </Button>
            )}
          </div>
        </div>
        {selected ? <Preview key={selected.id} tab={selected} reload={() => api.refresh()} /> : (
          <p className="m-auto p-8 text-sm text-text-muted">{api.loading ? "Loading…" : api.params.filter ? "No matching queries." : "Your SQL tabs will appear here."}</p>
        )}
      </div>
    </PageLayout>
  );
}

function Preview({tab, reload}: {tab: Session; reload: () => void}) {
  const navigate = useNavigate();
  const theme = useQueryManagerState(s => s.theme);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function open() {
    setBusy(true);
    const manager = useQueryManagerState.getState();
    if (tab.status === "ARCHIVE" && !await SessionApi.update_session_tab({session_id:tab.id, status:"ACTIVE"})) {
      setError("Could not reopen this query.");
    } else {
      await manager.addTab(tab.id);
      if (manager.getTab(tab.id)) navigate(`/app/query/${tab.id}`);
      else setError("Could not load this query.");
    }
    setBusy(false);
  }

  return (
    <section className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <div className="min-w-0 flex-1">
          {draft === undefined ? (
            <button className="flex max-w-full cursor-pointer items-center gap-2 font-medium hover:text-accent" title="Rename query" onClick={() => setDraft(tab.label)}>
              <span className="truncate">{tab.label}</span><span className="material-symbols-outlined !text-base">edit</span>
            </button>
          ) : (
            <form className="flex flex-wrap gap-2" onSubmit={async e => {
              e.preventDefault();
              if (!await SessionApi.update_session_tab({session_id:tab.id, label:draft.trim()})) return setError("Could not rename query.");
              setDraft(undefined);
              setError("");
              reload();
              useQueryManagerState.getState().changedTab(tab.id);
            }}>
              <input className="min-w-0 flex-1 rounded border border-border bg-surface px-2 text-sm" aria-label="Query name" autoFocus value={draft} onChange={e => setDraft(e.target.value)} />
              <Button type="submit" disabled={draft.trim().length < 2}>Save</Button>
              <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>Cancel</Button>
            </form>
          )}
          <p className="mt-1 truncate text-xs text-text-muted">{tab.server_name} / {tab.dbname}</p>
        </div>
        <Button className={primaryAction} disabled={busy || draft !== undefined} onClick={open}>Open in editor</Button>
      </div>
      {error && <p role="alert" className="p-3 text-sm text-error">{error}</p>}
      <div className="relative min-h-72 flex-1">
        {tab.sql ? <div className="absolute inset-0">
          <Editor height="100%" defaultLanguage="sql" value={tab.sql} theme={theme === "dark" ? "vs-dark" : "vs"}
            options={{readOnly:true, minimap:{enabled:false}, scrollBeyondLastLine:false, wordWrap:"on",
              fontSize:14, automaticLayout:true, padding:{top:18}, lineNumbersMinChars:3, tabSize:2}} />
        </div> : <p className="p-6 text-sm text-text-muted">This tab has no SQL yet.</p>}
      </div>
    </section>
  );
}
