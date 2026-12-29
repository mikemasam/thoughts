import { useRef, useState, type ReactNode } from "react";
import type { ResultState } from "../lib/types";
import ResultsTable from "./results/ResultsTable";
import MessagesPanel from "./results/MessagesPanel";
import HistoryPanel from "./HistoryPanel";
import SavedQueriesPanel from "./SavedQueriesPanel";
import {
  ResultStateContext,
  createResultStateStore,
  resultStateStoreCache,
} from "./results/result.ctx";
import { useQueryManagerState } from "@/state/ctx";
import LoadingOverlay from "./loading";

interface ResultComponentProps {
  result: ResultState;
  tabId: string;
}

type PreviewPane = "data" | "messages" | "history" | "queries";

const viewPanes: { key: PreviewPane; label: string }[] = [
  { key: "data", label: "Data" },
  { key: "messages", label: "Messages" },
  { key: "history", label: "History" },
  { key: "queries", label: "Saved Queries" },
];

function ResultProvider({
  tabId,
  result,
  children,
}: ResultComponentProps & { children: ReactNode }) {
  const storeRef = useRef<ReturnType<typeof createResultStateStore>>(null);
  if (!storeRef.current) {
    let cache: any = resultStateStoreCache[tabId];
    if (!cache || cache.getState().result.key != result.key) {
      const dbtype = useQueryManagerState.getState().getTab(tabId)?.server_dbtype;
      cache = createResultStateStore(tabId, result, dbtype);
      resultStateStoreCache[tabId] = cache;
    }
    storeRef.current = cache;
  }
  return (
    <ResultStateContext.Provider value={storeRef.current}>
      {children}
    </ResultStateContext.Provider>
  );
}
export default function ContentComponent({ tabId, result }: ResultComponentProps) {
  const historyRevision = useQueryManagerState((state) => state.changeRegistry[`query-history:${tabId}`]);
  const [viewPane, setViewPane] = useState<PreviewPane>("data");
  return (
    <div className="flex flex-1 min-h-0 flex-col bg-surface relative">
      <LoadingOverlay loading={result.running && viewPane !== "history"} />
      <div className="flex items-center border-b border-border bg-surface-raised">
        <div className="flex items-center">
          {viewPanes.slice(0, 3).map((t) => (
            <button
              key={t.key}
              onClick={() => setViewPane(t.key)}
              className={`px-4 uppercase leading-relaxed  py-1.5 text-xs text-left font-medium transition-colors ${
                viewPane === t.key
                  ? "border-b-2 border-accent text-accent-text"
                  : "text-text-faint hover:text-text-muted"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-0.5 border-l border-border pl-2">
          {viewPanes.slice(3).map((t) => (
            <button
              key={t.key}
              onClick={() => setViewPane(t.key)}
              className={`px-4 py-1.5 text-xs font-medium transition-colors ${
                viewPane === t.key
                  ? "border-b-2 border-accent text-accent-text"
                  : "text-text-faint hover:text-text-muted"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col flex-1 overflow-auto">
        <ResultProvider key={result.key} tabId={tabId} result={result}>
          {viewPane === "data" && <ResultsTable />}
          {viewPane === "messages" && <MessagesPanel />}
        </ResultProvider>
        {viewPane === "history" && <HistoryPanel key={historyRevision} tabId={tabId} />}
        {viewPane === "queries" && <SavedQueriesPanel />}
      </div>
    </div>
  );
}
