import { useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { useQueryManagerState } from "../../state/ctx";

const icons: any = {
  server: "lan",
  database: "database",
  schemas: "account_tree",
  schema: "menu_book",
  table: "table",
  default: "database",
};

const iconTile: any = {
  server: "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300",
  database: "bg-[#5E6AD2]/10 text-[#5E6AD2] dark:bg-[#5E6AD2]/20",
  schemas: "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300",
  schema:
    "bg-amber-500/10 text-[#B25E00] dark:bg-amber-400/15 dark:text-amber-300",
  table: "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300",
  default: "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300",
};
export default function SchemaTree() {
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const connectionsReloadKey = useQueryManagerState(
    (s) => s.changeRegistry["connections"] ?? "default",
  );

  return (
    <div className="flex h-full flex-col">
      <div className="px-0.5 py-2">
        <div className="group flex items-center gap-2 rounded-lg border border-black/[0.08] bg-white px-2.5 py-[7px] shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-all focus-within:border-[#5E6AD2]/60 focus-within:shadow-[0_0_0_3px_rgba(94,106,210,0.15)] hover:border-black/[0.12] dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-white/20">
          <span className="material-symbols-outlined !text-[16px] text-gray-400">
            search
          </span>
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter..."
            className="w-full bg-transparent text-[13px] text-gray-900 outline-none placeholder:text-gray-400 dark:text-gray-100 dark:placeholder:text-gray-500"
          />
          {search ? (
            <button
              onClick={() => {
                setSearch("");
                searchRef.current?.focus();
              }}
              className="flex h-4 w-4 items-center justify-center rounded-full bg-gray-200 hover:bg-gray-300 dark:bg-white/15 dark:hover:bg-white/25"
              aria-label="Clear search"
            >
              <span className="material-symbols-outlined !text-[12px] text-gray-600 dark:text-gray-200">
                close
              </span>
            </button>
          ) : (
            <kbd className="hidden shrink-0 items-center rounded border border-black/[0.08] bg-gray-50 px-1 text-[10px] font-medium text-gray-400 group-focus-within:hidden dark:border-white/10 dark:bg-white/5 sm:flex">
              ⌘K
            </kbd>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-auto outline-none pb-2">
        <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-1 text-[12px] font-medium text-gray-500 dark:text-gray-400">
          <span>Connections</span>
        </div>
        <RenderBlock depth={0} key={connectionsReloadKey} />
      </div>
    </div>
  );
}

function RenderBlock({ depth, item }: any) {
  const [state, setState] = useState<{
    node: any;
    loading: boolean;
    error: string | null;
  }>({
    node: null,
    loading: false,
    error: null,
  });

  const is_running = useRef(false);
  const load = async () => {
    if (is_running.current) return;
    is_running.current = true;
    const data = {
      action: item?.type ?? "root",
      params: item?.params ?? {},
    };
    setState((s) => ({ ...s, loading: true }));
    const res: any = await api.post<any>("/tools/tree", data);
    console.log(res);
    setState((s) => ({
      ...s,
      node: res.data,
      loading: false,
      error: !res.success ? res.message : depth === 0 ? "Saved connections appear here" : "No results",
    }));
    is_running.current = false;
  };
  useEffect(() => {
    load();
  }, [item]);
  const items = state.node?.items ?? [];
  return (
    <div className="space-y-[2px]">
      {state.node &&
        items.map((item: any) => (
          <RenderItem item={item} key={item.key} depth={depth} />
        ))}
      {state.loading && (
        <div className="flex flex-col gap-1.5 px-1 py-1">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[28px] animate-pulse rounded-md bg-gray-100 dark:bg-white/[0.06]"
              style={{ marginLeft: depth * 12, opacity: 1 - i * 0.25 }}
            />
          ))}
        </div>
      )}
      {!state.loading && items.length === 0 && (
        <div className="flex flex-col items-center gap-1 px-2 py-6 text-center">
          <span className="material-symbols-outlined !text-[20px] text-gray-300 dark:text-gray-600">
            search_off
          </span>
          <span className="text-[12px] text-gray-400">{state.error}</span>
        </div>
      )}
    </div>
  );
}

function RenderItem({ item, depth }: any) {
  const navigate = useNavigate();
  const appState = useQueryManagerState();
  const [state, setState] = useState<any>({
    expand: false,
  });
  return (
    <div className="overflow-hidden">
      <div
        role="treeitem"
        aria-expanded={state.expand}
        className={`group flex h-[28px] w-full cursor-pointer select-none items-center gap-1.5 rounded-md pr-1.5 text-[13px] transition-all duration-100 active:scale-[0.995] ${"hover:bg-[#F0F1F4]/80 hover:shadow-[inset_0_0_0_1px_rgba(0,0,0,0.03)] dark:hover:bg-white/[0.06]"}`}
        style={{ paddingLeft: 4 + depth * 5 }}
        onClick={() =>
          setState((s: any) => ({
            ...s,
            expand: !s.expand,
          }))
        }
      >
        <span
          className={`material-symbols-outlined shrink-0 !text-[16px] text-gray-400 transition-transform duration-150 dark:text-gray-500 ${
            state.expand ? "rotate-90" : ""
          }`}
        >
          chevron_right
        </span>
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] ${iconTile[item.type] ?? iconTile["default"]}`}
        >
          <span className="material-symbols-outlined !text-[14px]">
            {icons[item.type] ?? icons["default"]}
          </span>
        </span>
        <span
          title={item.label}
          className={`flex-1 truncate text-left font-normal text-gray-800 dark:text-gray-200 ${item.opts?.secondary ? "!text-gray-400 dark:!text-gray-500" : ""}`}
        >
          {item.label}
        </span>
        {(item.type === "server" || item.type === "database") && (
          <button type="button" title="Database activity" aria-label={`Database activity for ${item.label}`}
            className="material-symbols-outlined !text-base rounded text-text-muted hover:text-accent opacity-0 group-hover:opacity-100 focus:opacity-100"
            onClick={event => {
              event.stopPropagation();
              const params = new URLSearchParams({id: String(item.params.server_connection_id)});
              if (item.params.dbname) params.set("db", item.params.dbname);
              navigate("/app/activity?" + params);
            }}>monitoring</button>
        )}
        {item.opts?.new_tab && (
          <span
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              appState.initSession(item.opts.new_tab).then(id => {
                if (id) navigate(`/app/query/${id}`);
              });
            }}
            className="hidden h-5 w-5 shrink-0 items-center justify-center rounded-md border border-black/[0.06] bg-white text-gray-400 shadow-sm hover:border-[#5E6AD2]/40 hover:text-[#5E6AD2] group-hover:flex dark:border-white/10 dark:bg-white/10 dark:text-gray-300"
          >
            <span
              title="New Tab"
              className="material-symbols-outlined !text-[14px]"
            >
              add
            </span>
          </span>
        )}

        {item.sublabel ? (
          <span className="shrink-0 rounded px-1 py-px text-[11px] font-medium tabular-nums text-gray-400 dark:text-gray-500">
            {item.sublabel}
          </span>
        ) : null}
      </div>
      <div
        className={`grid transition-all duration-150 ease-out ${state.expand ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
      >
        <div className="overflow-hidden">
          {state.expand && <RenderBlock item={item} depth={depth + 1} />}
        </div>
      </div>
    </div>
  );
}
