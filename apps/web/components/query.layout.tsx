import { useState, type ReactNode } from "react";
import BrowserTree from "./BrowserTree/index";
import { Button } from "./form";
import { useResize } from "../hooks/useResize";
import { Link } from "react-router-dom";
import { useAuthState } from "@/state/auth.ctx";

interface LayoutProps {
  children: ReactNode;
}

const MIN_SIDEBAR = 180;
const MAX_SIDEBAR = 500;

export default function QueryLayout({ children }: LayoutProps) {
  const auth = useAuthState();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const { size: sidebarWidth, handleDragStart } = useResize({
    direction: "left",
    initialValue: 256,
    min: MIN_SIDEBAR,
    max: MAX_SIDEBAR,
  });

  return (
    <div className="flex h-full w-full gap-2 p-1 text-text antialiased [font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif] bg-surface">
      {sidebarOpen && (
        <aside
          className="relative flex flex-shrink-0 select-none flex-col rounded-xl border border-black/[0.06] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_12px_rgba(0,0,0,0.04)] dark:border-white/[0.08]  dark:shadow-none"
          style={{ width: sidebarWidth }}
        >
          {/* Linear workspace header */}
          <div className="flex items-center gap-2 px-2.5 pt-2.5 pb-1">
            <div className="material-symbols-outlined flex h-6 w-6 items-center justify-center rounded-md text-[#5E6AD2] text-[13px] font-semibold">
              cognition
            </div>
            <span className="flex-1 truncate text-[13px] font-medium text-gray-900 dark:text-gray-100">
              {auth.config.appname}
            </span>
            <Button
              variant="ghost"
              icon="keyboard_double_arrow_left"
              onClick={() => setSidebarOpen(false)}
            ></Button>
          </div>
          {/* Linear toolbar */}
          <div className="flex items-center gap-1 px-2.5 pb-2">
            <span className="flex-1 text-[12px] font-medium text-gray-500 dark:text-gray-400">
              Browser
            </span>
            <Link to="/app/connections/create">
              <Button variant="ghost" title="New connection" icon="add" />
            </Link>
            <Link to="/app/connections">
              <Button variant="ghost" title="Connections" icon="list" />
            </Link>
          </div>
          <div
            onMouseDown={handleDragStart}
            className="absolute right-[-5px] top-2 bottom-2 z-30 w-[7px] cursor-col-resize rounded-full transition-colors hover:bg-[#5E6AD2]/30 active:bg-[#5E6AD2]/50"
          />
          <div className="min-h-0 flex-1 overflow-auto px-1 pb-3">
            <BrowserTree />
          </div>
        </aside>
      )}

      {!sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(true)}
          title="Show sidebar"
          className="flex w-11 cursor-pointer flex-col items-center gap-2 rounded-xl border border-black/[0.06] bg-white py-2.5 shadow-sm hover:bg-[#F0F1F4] dark:border-white/[0.08] dark:bg-[#16191D] dark:hover:bg-white/10"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-[#5E6AD2] to-[#8A5CE5] text-[13px] font-semibold text-white">
            T
          </div>
          <span className="material-symbols-outlined !text-[18px] text-gray-400">
            keyboard_double_arrow_right
          </span>
        </div>
      )}

      <main className="flex flex-1 flex-col min-w-0 overflow-hidden rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-white/[0.08] dark:bg-[#16191D] dark:shadow-none">
        {children}
      </main>
    </div>
  );
}
