import { useResultState } from "../results/result.ctx";

export default function MessagesPanel() {
  const result = useResultState((a) => a.result);
  if (result.last_status == 0) return null;
  return (
    <div className="flex flex-col">
      <pre
        className={`whitespace-pre-wrap p-4 font-mono text-xs text-text-muted ${result.error ? "!text-error" : ""}`}
      >
        {result?.message || "No messages"}
      </pre>
      {result?.timing_ms != null && (
        <pre className="whitespace-pre-wrap p-4 font-mono text-xs text-text-muted border-t border-gray-900 ">
          Query runtime {result?.timing_ms}ms
        </pre>
      )}
      {!!result?.sql && (
        <pre className="whitespace-pre-wrap p-4 font-mono text-xs text-text-muted border-t border-gray-900 underline">
          {result?.sql || ""}
        </pre>
      )}
    </div>
  );
}
