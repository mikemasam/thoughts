import WorkspaceStart from "@/pages/query/WorkspaceStart";
import { useEffect, useState } from "react";
import QueryTool from "../query/QueryTool";
import { useQueryManagerState } from "../../state/ctx";
import { Button } from "../form";
import QueryTabAutoSave from "./QueryTabAutoSave";
import { Link, useMatch, useNavigate, useOutlet } from "react-router-dom";
import { SessionApi } from "@/state/sessions.api";
import EditableText from "../form/EditableText";
import { AuthApi } from "@/state/auth.ctx";
import AiChat from "../ai/AiChat";
import { useResize } from "@/hooks/useResize";

export default function QueryTabs() {
  const appState = useQueryManagerState();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const query = useMatch("/app/query/:tabId");
  const page = query ? null : outlet;
  const activeId = appState.activeTabId;
  const requested = query?.params.tabId;
  const target = appState.tabs.find(tab => String(tab.id) === requested)?.id;
  const { status, switchTab } = appState;

  useEffect(() => {
    if (status !== "ready" || page) return;
    if (target) {
      if (target !== activeId) switchTab(target);
    } else if (activeId || requested) {
      navigate(activeId ? `/app/query/${activeId}` : "/app", { replace: true });
    }
  }, [status, page, target, activeId, requested, navigate, switchTab]);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setVisited((previous) => {
      const next = new Set(
        appState.tabs
          .filter((tab) => tab.id === activeId || previous.has(tab.id))
          .map((tab) => tab.id),
      );
      return next.size === previous.size && [...next].every((id) => previous.has(id))
        ? previous
        : next;
    });
  }, [activeId, appState.tabs]);

  const { size: rightWidth, handleDragStart: handleHorizontalDrag } = useResize(
    {
      direction: "right",
      initialValue: 380,
      min: 0,
      max: 560,
    },
  );

  const updateSessionName = async (tabId: string, label: string) => {
    await SessionApi.update_session_tab({
      session_id: tabId,
      label: label,
    });
    appState.addTab(tabId);
  };
  const logout = async () => {
    await AuthApi.logout();
    // Drop query results and all other in-memory state from this session.
    window.location.reload();
  };

  return (
    <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
      <div className="flex items-center bg-surface-raised">
        <div className="flex flex-row items-center justify-center pl-5 pr-2">
          <Link to="/app/sessions" title="Saved queries" aria-label="Saved queries">
            <span className="mr-2 shrink-0 rounded px-1.5 py-0.5 !text-[18px] font-medium text-text-muted leading-normal material-symbols-outlined cursor-pointer">
              search
            </span>
          </Link>
          <span className="mr-2 shrink-0 rounded bg-gray-800 px-1.5 py-0.5 text-[8px] font-medium text-text-muted leading-normal">
            {appState.tabs.length}
          </span>
        </div>

        <div className="flex flex-1 items-stretch overflow-x-auto">
          {appState.tabs.map((tab, $index) => {
            const isActive = !page && tab.id === activeId;
            return (
              <div
                key={tab.id}
                data-tab-id={tab.id}
                onClick={() => { if (!isActive) navigate(`/app/query/${tab.id}`); }}
                className={`group relative flex shrink-0 cursor-pointer items-center gap-1.5 transition-colors duration-150 rounded-sm ${
                  isActive
                    ? "bg-surface text-text"
                    : "bg-transparent text-text-dim hover:bg-surface-overlay"
                }`}
              >
                {isActive && (
                  <span className="absolute inset-x-0 top-0 h-0.5 bg-accent mx-2" />
                )}
                {!isActive && (
                  <span className="absolute inset-x-0 top-0 h-0.5 bg-surface-overlay mx-2" />
                )}

                {$index == 0 && (
                  <span className="absolute left-0 top-1/4 bottom-1/4 w-px border border-surface-hover" />
                )}
                <span className="absolute right-0 top-1/4 bottom-1/4 w-px border border-surface-hover" />

                <div className="flex items-center gap-1.5 px-3 py-2.5 pl-4">
                  <span className="whitespace-nowrap text-[13px] leading-none  min-w-[100px] flex flex-row">
                    {tab.last_change_sec > tab.last_save_sec ? " * " : ""}
                    <EditableText
                      text={tab.label}
                      onChange={(t: string) => {
                        updateSessionName(tab.id, t);
                      }}
                    />
                  </span>

                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      appState.closeTab(tab.id);
                    }}
                    className="material-symbols-outlined text-red-300 !text-sm"
                  >
                    close
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center self-stretch border-l border-border">
          <Link to="/app/settings">
            <Button icon="settings" variant="tab" label="Settings" />
          </Link>
          <Button onClick={logout} icon="logout" variant="tab" label="Logout" />
          <div className="h-4 w-px bg-border-light" />
        </div>
      </div>
      {page ?? (status === "ready" && appState.tabs.length === 0 && <WorkspaceStart />)}
      {appState.tabs.map((tab) => {
        const active = !page && tab.id === activeId;
        if (!active && !visited.has(tab.id)) return null;

        return (
          <div
            key={tab.id}
            className={active ? "flex min-h-0 flex-1 border-b border-border" : "hidden"}
          >
            <QueryTool tabId={tab.id} active={active} />

            {tab.ai.visible && (
              <>
                <div
                  onMouseDown={handleHorizontalDrag}
                  className="group relative w-2 shrink-0 cursor-col-resize border-l border-border bg-transparent hover:bg-accent/10 active:bg-accent/20 transition-colors"
                >
                  <div className="absolute left-1/2 top-1/2 h-8 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-border-light group-hover:bg-accent group-active:bg-accent transition-colors" />
                </div>
                <div
                  className="flex shrink-0 overflow-hidden"
                  style={{ width: rightWidth }}
                >
                  <AiChat tabId={tab.id} />
                </div>
              </>
            )}
          </div>
        );
      })}
      <QueryTabAutoSave />
    </div>
  );
}
