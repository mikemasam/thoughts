import { useApi } from "@/api/useApi";
import { Button } from "@/components/form";
import EditableText from "@/components/form/EditableText";
import PageLayout from "@/components/PageLayout";
import { useQueryManagerState } from "@/state/ctx";
import { SessionApi } from "@/state/sessions.api";
import { Editor } from "@monaco-editor/react";
import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

export default function SessionsPage() {
  const api = useApi("/tools/sessions", { appendPages: true });
  const [selected, setSelected] = useState<any>(null);
  const sessions = api.data;
  useEffect(() => {
    const items = api.data ?? [];
    const foundIndex = items?.findIndex((i) => i.id == selected?.id);
    if (foundIndex != -1) {
      setSelected(api.data?.[foundIndex]);
    } else {
      setSelected(api.data?.[0]);
    }
  }, [api.data]);
  return (
    <PageLayout title="Saved Queries">
      <div className="grid grid-cols-8 min-w-[80vw] gap-2 p-4 overflow-y-hidden">
        <div className="col-span-2 flex flex-col gap-1 border-r border-surface-raised pr-1 overflow-y-hidden min-h-0">
          <div className="px-3 py-0.5">
            <div className="relative">
              <span className="material-symbols-outlined absolute left-0 top-1/2 !text-sm -translate-y-1/2 text-text-faint">
                search
              </span>
              <input
                onChange={(e) => api.slow({ filter: e.target.value })}
                placeholder="Search..."
                className="w-full bg-transparent py-1 pl-5 pr-2 text-xs text-text outline-none placeholder:text-text-faint"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2 overflow-y-scroll">
            {sessions.map((tab) => (
              <div
                key={tab.id}
                className="group flex items-center gap-3 rounded-lg bg-surface-raised p-3 transition-colors hover:border-accent/30 hover:bg-surface-hover"
                onClick={() => setSelected(tab)}
              >
                <span className="material-symbols-outlined text-xl text-accent">
                  tab
                </span>
                <div className="flex-1 overflow-x-hidden">
                  <span className="text-ellipsis font-medium text-sm">
                    {tab.label}
                  </span>
                  <div className="flex flex-row gap-2">
                    <div className="truncate text-xs text-text-muted">
                      {tab.dbname}
                    </div>
                    <div className="truncate text-xs text-text-muted">
                      {DateTime.fromSQL(tab.updated_at).toRelative()}
                    </div>
                  </div>
                </div>

                {tab.id == selected?.id && (
                  <span className="material-symbols-outlined text-xl text-accent">
                    check
                  </span>
                )}
              </div>
            ))}
            {api.error && <p role="alert">{api.error}</p>}
            {(api.hasMore || api.error) && (
              <Button
                className="self-center"
                disabled={api.loading}
                onClick={() => api.error ? api.retry() : api.nextPage()}
              >
                {api.error ? "Retry" : api.loading ? "Loading…" : "Load more queries"}
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-col p-2 col-span-6">
          <CodeView tab={selected} reload={api.refresh} />
        </div>
      </div>
    </PageLayout>
  );
}

function CodeView({ tab, reload }: any) {
  const navigate = useNavigate();
  const appState = useQueryManagerState();
  const theme = useQueryManagerState((s) => s.theme);
  const monacoTheme = theme === "dark" ? "vs-dark" : "vs";
  if (!tab) return null;
  const sql = tab.sql ?? "//Empty";
  const updateSessionName = async (label: string) => {
    await SessionApi.update_session_tab({
      session_id: tab.id,
      label: label,
    });
    reload?.();
    appState.changedTab(tab?.id);
  };
  return (
    <div className="flex flex-1 flex-col gap-2 mb-5">
      <div className="flex flex-row gap-4">
        <div className="flex-1">
          <EditableText
            onChange={updateSessionName}
            className="font-medium text-sm"
            text={tab.label}
          />
          <div className="text-xs text-text-muted">
            {tab.dbname}
            {" ~ "}
            <b>{tab.server_name}</b>
          </div>
        </div>
        <Button
          icon="edit_document"
          variant="icon"
          onClick={() => {
            appState.addTab(tab?.id);
            navigate("/app");
          }}
        />
      </div>
      <Editor
        height="100%"
        width="100%"
        defaultLanguage="sql"
        value={sql}
        theme={monacoTheme}
        options={{
          language: "sql",
          readOnly: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: "on",
          fontSize: 14,
          automaticLayout: true,
          padding: { top: 12, bottom: 12 },
          lineNumbersMinChars: 3,
          tabSize: 2,
          fontFamily:
            "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
        }}
      />
    </div>
  );
}
