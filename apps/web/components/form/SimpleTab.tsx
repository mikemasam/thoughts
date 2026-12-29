import { useState } from "react";
export default function SimpleTab({
  tabs,
  active,
  children,
}: {
  tabs: { label: string; key: string; disabled?: boolean }[];
  active: string;
  children: (tab_key: string | null) => any;
}) {
  const [active_key, setActiveKey] = useState<string | null>(active);
  return (
    <>
      <div className="flex border-2 border-black bg-transparent font-mono">
        {tabs.map((tab) => {
          if (tab.disabled) return null;
          const is_active = tab.key == active_key;
          return (
            <div
              key={tab.label}
              onClick={() => setActiveKey(tab.key)}
              className={`
            flex flex-row items-center flex-1 justify-center gap-2 px-6 py-3 uppercase tracking-widest text-xs font-bold transition-none
            ${
              is_active
                ? "bg-black text-white"
                : "bg-transparent text-black dark:text-text-faint hover:bg-black hover:text-white"
            }
          `}
            >
              <span
                className={`material-symbols-outlined !text-[18px] select-none ${
                  is_active ? "text-lime-500" : "opacity-50"
                }`}
              >
                {is_active ? "check_circle" : "check_circle"}
              </span>

              <span>{tab.label}</span>
            </div>
          );
        })}
      </div>
      {children?.(active_key)}
    </>
  );
}
