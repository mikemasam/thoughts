import { useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import { useApi } from "@/api/useApi";
import { useQueryManagerState } from "@/state/ctx";
import Button from "./form/Button";

interface HistoryEntry {
  id: number;
  sql: string;
  submitted_at_ms: number;
  status: "dispatched" | "success" | "failed";
  error_message: string | null;
}

const statusLabels = {
  dispatched: "Dispatched",
  success: "Succeeded",
  failed: "Failed",
};

const statusStyles = {
  dispatched: "bg-surface-overlay text-text-muted",
  success: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  failed: "bg-red-500/10 text-red-700 dark:text-red-400",
};

export default function HistoryPanel({ tabId }: { tabId: string }) {
  const [copyFeedback, setCopyFeedback] = useState<{ id: number; message: string }>();
  const initialParams = useMemo(() => ({ tab_id: tabId, page: 1 }), [tabId]);
  const history = useApi<HistoryEntry>("/tools/query/history", {
    initialParams,
    pageSize: 50,
    appendPages: true,
  });

  const active = useQueryManagerState((state) => state.activeTabId === tabId);
  const refresh = useRef(history.refresh);
  useEffect(() => {
    refresh.current = history.refresh;
  }, [history.refresh]);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh.current(), 10_000);
    return () => window.clearInterval(timer);
  }, [active]);

  const copySql = async (item: HistoryEntry) => {
    try {
      await navigator.clipboard.writeText(item.sql);
      setCopyFeedback({ id: item.id, message: "SQL copied" });
    } catch {
      setCopyFeedback({ id: item.id, message: "Could not copy SQL" });
    }
  };

  return (
    <div className="space-y-2 px-3 py-3 text-xs text-text-muted">
      <div className="flex items-center gap-1.5 px-1 py-1" role="status">
        <span
          aria-hidden="true"
          className={`material-symbols-outlined !text-sm ${history.loading ? "animate-spin text-accent" : ""}`}
        >
          refresh
        </span>
        {history.loading ? "Refreshing history…" : "Auto-refresh every 10 seconds"}
      </div>
      {history.data.map((item) => {
        const submitted = DateTime.fromMillis(item.submitted_at_ms);
        const preview = item.sql.replace(/\s+/g, " ").trim();
        return (
          <details key={item.id} className="group rounded-lg border border-border bg-surface-raised">
            <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="material-symbols-outlined shrink-0 !text-base transition-transform group-open:rotate-90">
                chevron_right
              </span>
              <code className="min-w-0 flex-1 basis-32 truncate text-text">
                {preview.length > 100 ? `${preview.slice(0, 100)}…` : preview}
              </code>
              <span className={`shrink-0 rounded-full px-2 py-0.5 font-medium ${statusStyles[item.status]}`}>
                {statusLabels[item.status]}
              </span>
              <time className="shrink-0 tabular-nums" dateTime={submitted.toISO() ?? undefined}>
                {submitted.toLocaleString(DateTime.DATETIME_MED_WITH_SECONDS)}
              </time>
            </summary>
            <div className="space-y-2 border-t border-border px-3 py-3">
              <div className="rounded-md bg-surface">
                <div className="flex items-center justify-end gap-2 px-2 pt-1">
                  <span role="status">{copyFeedback?.id === item.id ? copyFeedback.message : ""}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    icon="content_copy"
                    title="Copy SQL"
                    aria-label="Copy SQL"
                    className="size-7 justify-center hover:bg-surface-hover [&>span]:!text-base"
                    onClick={() => void copySql(item)}
                  />
                </div>
                <pre className="max-h-64 overflow-auto px-3 pb-3 leading-relaxed text-text"><code>{item.sql}</code></pre>
              </div>
              {item.status === "failed" && item.error_message && (
                <p className="whitespace-pre-wrap rounded-md bg-red-500/10 p-2 [overflow-wrap:anywhere] text-red-700 dark:text-red-400">
                  {item.error_message}
                </p>
              )}
            </div>
          </details>
        );
      })}
      {history.error && (
        <div className="flex items-center gap-2 py-2">
          <p role="alert">{history.error}</p>
          <Button
            variant="ghost"
            onClick={() => history.retry()}
          >
            Retry
          </Button>
        </div>
      )}
      {!history.loading && !history.error && history.data.length === 0 && (
        <p className="py-2">No query history for this tab.</p>
      )}
      {history.hasMore && !history.error && (
        <div className="flex justify-center p-3">
          <Button variant="ghost" disabled={history.loading} onClick={() => history.nextPage()}>
            Load older
          </Button>
        </div>
      )}
    </div>
  );
}
