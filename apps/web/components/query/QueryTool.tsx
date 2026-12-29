import { useCallback, useEffect, useRef } from "react";
import ConnectionBar from "../connections/ConnectionBar";
import QueryToolActions from "./QueryToolActions";
import SQLEditor, { type SQLEditorHandle } from "./SQLEditor";
import ContentComponent from "../ContentComponent";
import { useQueryManagerState } from "../../state/ctx";
import { useResize } from "../../hooks/useResize";
import { runSqlQuery } from "./actions";

interface QueryToolProps {
  tabId: string;
  active: boolean;
}

export default function QueryTool({ tabId, active }: QueryToolProps) {
  const tab = useQueryManagerState((state) => state.getTab(tabId));
  const editorRef = useRef<SQLEditorHandle>(null);
  const { size: editorHeight, handleDragStart: handleVerticalDrag } = useResize(
    {
      direction: "vertical",
      initialValue: 300,
      min: 80,
    },
  );
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => editorRef.current?.layout());
    return () => cancelAnimationFrame(frame);
  }, [active]);
  const runQuery = useCallback(
    async (selection_type: string) => {
      runSqlQuery(tabId, editorRef.current?.getSql(selection_type));
    },
    [tabId],
  );
  const handleSqlChange = useCallback(
    (sql: string) => {
      useQueryManagerState.getState().updateTabSql(tabId, sql);
    },
    [tabId],
  );
  if (!tab) return null;
  return (
    <div className="flex flex-1 min-w-0 min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-1 shrink-0">
        <ConnectionBar tabId={tabId} />
        <QueryToolActions tabId={tabId} running={tab.result.running} onRun={runQuery} />
      </div>

      <div
        className="flex min-h-0 shrink-0 border-b border-border"
        style={{ height: editorHeight }}
      >
        <div className="flex-1 min-w-0">
          <SQLEditor
            ref={editorRef}
            tabId={tabId}
            defaultValue={tab.sql}
            onChange={handleSqlChange}
            onRunQuery={runQuery}
          />
        </div>

      </div>

      {/* Drag handle */}
      <div
        onMouseDown={handleVerticalDrag}
        className="group relative h-2 shrink-0 cursor-row-resize border-b border-border bg-transparent hover:bg-accent/10 active:bg-accent/20 transition-colors"
      >
        <div className="absolute left-1/2 top-1/2 h-0.5 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full bg-border-light group-hover:bg-accent group-active:bg-accent transition-colors" />
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <ContentComponent
          tabId={tab.id}
          result={tab.result}
        />
      </div>
    </div>
  );
}
