import { useEffect, useState } from "react";
import { api } from "@/api";

type Update = { current: string; available: string; command: string; shell: string };

export default function UpdateNotice() {
  const [update, setUpdate] = useState<Update>();
  const [copyLabel, setCopyLabel] = useState("Copy command");

  useEffect(() => {
    const controller = new AbortController();
    // Keep this optional request out of the global loading indicator.
    fetch(api.getUri({ url: "/update" }), {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) => response.json())
      .then(({ data }) => {
        if (data?.available && !controller.signal.aborted) setUpdate(data);
      })
      .catch(() => {}); // Offline startup and older servers are supported.
    return () => controller.abort();
  }, []);

  if (!update) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(update.command);
      setCopyLabel("Copied");
    } catch {
      setCopyLabel("Select and copy the command above");
    }
  };

  return (
    <aside
      aria-label="Software update"
      className="fixed inset-x-4 bottom-5 z-50 rounded-xl border border-border bg-surface-raised p-4 text-sm text-text shadow-xl sm:left-auto sm:w-96"
    >
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="material-symbols-outlined text-accent">system_update_alt</span>
        <strong role="status">Thoughts v{update.available} is available</strong>
        <button type="button" aria-label="Dismiss update" onClick={() => setUpdate(undefined)}
          className="material-symbols-outlined ml-auto cursor-pointer text-text-muted hover:text-text">close</button>
      </div>
      <p className="mt-2 text-text-muted">
        To update from v{update.current}, close Thoughts, stop any running Thoughts service and run this in {update.shell}.
      </p>
      <code className="my-3 block select-all break-all rounded-md bg-surface p-2 text-xs">{update.command}</code>
      <button type="button" onClick={copy} className="cursor-pointer font-medium text-accent hover:underline">
        {copyLabel}
      </button>
    </aside>
  );
}
