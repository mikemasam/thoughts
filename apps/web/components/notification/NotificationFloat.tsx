import { useEffect, useRef } from "react";
import { useNotification } from "./notification.ctx";
import { DateTime } from "luxon";

const statusStyles = {
  success: { icon: "check_circle", tone: "bg-success/10 text-success" },
  error: { icon: "error", tone: "bg-error/10 text-error" },
  info: { icon: "info", tone: "bg-accent/10 text-accent" },
};

export default function NotificationFloat() {
  const items = useNotification((state) => state.items);
  const clear = useNotification((state) => state.clear);
  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-3 top-3 z-50 flex flex-col gap-2 sm:left-auto sm:right-4 sm:top-4 sm:w-88">
      {items.map((item) => {
        const status = item.type === "success" || item.type === "error" ? item.type : "info";
        const { icon, tone } = statusStyles[status];

        return (
          <div
            key={item.key}
            className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-border bg-surface-raised p-2.5 shadow-lg"
          >
            <span
              aria-hidden="true"
              className={`material-symbols-outlined flex size-8 shrink-0 items-center justify-center rounded-lg !text-lg ${tone}`}
            >
              {icon}
            </span>
            <div
              role={status === "error" ? "alert" : "status"}
              className="min-w-0 flex-1 py-1 text-sm leading-relaxed text-text [overflow-wrap:anywhere]"
            >
              {item.label}
            </div>
            <button
              type="button"
              onClick={() => clear(item.key)}
              title="Dismiss"
              aria-label="Dismiss notification"
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-overlay hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span aria-hidden="true" className="material-symbols-outlined !text-base">close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function NotificationFloatService() {
  const ref = useRef<any>(-1);
  const loading_count = useNotification((state) => state.loadingCount);
  useEffect(() => {
    ref.current = setInterval(() => {
      const old_keys = useNotification
        .getState()
        .items.filter(
          (i) => i._time < DateTime.now().plus({ seconds: 4 }).toMillis(),
        )
        .map((i) => i.key);
      old_keys.forEach((k) => useNotification.getState().clear(k));
    }, 1000 * 6);
    return () => clearInterval(ref.current);
  }, [useNotification]);

  if (loading_count < 1) return null;
  return (
    <div className="fixed bottom-0 left-0 w-full h-0.5 overflow-hidden z-50">
      <div className="h-full w-1/3 bg-accent animate-bottom-loader motion-reduce:animate-none" />
    </div>
  );
}
