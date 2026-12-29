import { useApi } from "@/api/useApi";
import { useQueryManagerState } from "@/state/ctx";
import { DateTime } from "luxon";
import Button from "./form/Button";

interface SavedQuery {
  id: string;
  label: string;
  server_name: string;
  dbname: string;
  updated_at: string;
}

export default function SavedQueriesPanel() {
  const queries = useApi<SavedQuery>("/tools/sessions");
  const openQuery = useQueryManagerState((state) => state.addTab);
  const page = queries.params.page;

  return (
    <div className="space-y-2 px-3 py-3 text-xs text-text-muted">
      {queries.data.map((query) => {
        const updated = DateTime.fromSQL(query.updated_at);
        const updatedAt = updated.isValid ? updated : DateTime.fromISO(query.updated_at);

        return (
          <article key={query.id} className="flex items-center gap-3 rounded-lg border border-border bg-surface-raised px-3 py-2.5">
            <span aria-hidden="true" className="material-symbols-outlined shrink-0 rounded-md bg-accent/10 p-1.5 !text-base text-accent">
              code
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-sm font-medium text-text">
                {query.label || "Untitled query"}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="min-w-0 truncate">
                  {[query.server_name, query.dbname].filter(Boolean).join(" / ")}
                </span>
                {updatedAt.isValid && (
                  <time
                    dateTime={updatedAt.toISO() ?? undefined}
                    title={updatedAt.toLocaleString(DateTime.DATETIME_MED)}
                  >
                    {updatedAt.toRelative()}
                  </time>
                )}
              </div>
            </div>
            <Button variant="ghost" icon="open_in_new" onClick={() => openQuery(query.id)}>
              Open
            </Button>
          </article>
        );
      })}

      {queries.loading && <p role="status" className="py-2">Loading saved queries…</p>}
      {queries.error && <p role="alert" className="py-2">{queries.error}</p>}
      {!queries.loading && !queries.error && queries.data.length === 0 && (
        <p className="rounded-lg border border-border px-3 py-4">No saved queries on this page.</p>
      )}
      {page != null && (
        <nav aria-label="Saved queries pages" className="flex items-center justify-center gap-2 pt-2">
          <Button
            variant="ghost"
            icon="chevron_left"
            aria-label="Previous page"
            title="Previous page"
            disabled={queries.loading || page <= 1}
            onClick={() => queries.prevPage()}
          />
          <span className="tabular-nums">Page {page}</span>
          <Button
            variant="ghost"
            icon="chevron_right"
            aria-label="Next page"
            title="Next page"
            disabled={queries.loading || !queries.hasMore}
            onClick={() => queries.nextPage()}
          />
        </nav>
      )}
    </div>
  );
}
