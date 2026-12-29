import { useState } from "react";
import { useQueryManagerState } from "@/state/ctx";
import { SunIcon, MoonIcon } from "@/lib/icons";
import PageLayout from "@/components/PageLayout";

const TABS = ["Theme", "Preferences"] as const;

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]>("Theme");

  return (
    <PageLayout title="Settings">
      <div className="flex h-[65vh]">
        <nav className="flex w-36 flex-col gap-0.5 border-r border-border p-3">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`rounded px-3 py-1.5 text-left text-sm transition-colors ${
                activeTab === tab
                  ? "bg-surface-hover text-text"
                  : "text-text-dim hover:bg-surface-hover hover:text-text"
              }`}
            >
              {tab}
            </button>
          ))}
        </nav>
        <div className="flex-1 p-6">
          {activeTab === "Theme" && <ThemeTab />}
          {activeTab === "Preferences" && <PreferencesTab />}
        </div>
      </div>
    </PageLayout>
  );
}

function ThemeTab() {
  const theme = useQueryManagerState((s) => s.theme);
  const setTheme = useQueryManagerState((s) => s.setTheme);

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-base font-semibold text-text">Appearance</h3>
      <div className="flex gap-3">
        <button
          onClick={() => setTheme("light")}
          className={`flex flex-1 flex-col items-center gap-2 rounded-lg border p-4 transition-colors ${
            theme === "light"
              ? "border-accent bg-accent/10"
              : "border-border hover:bg-surface-hover"
          }`}
        >
          <SunIcon />
          <span className="text-sm text-text">Light</span>
        </button>
        <button
          onClick={() => setTheme("dark")}
          className={`flex flex-1 flex-col items-center gap-2 rounded-lg border p-4 transition-colors ${
            theme === "dark"
              ? "border-accent bg-accent/10"
              : "border-border hover:bg-surface-hover"
          }`}
        >
          <MoonIcon />
          <span className="text-sm text-text">Dark</span>
        </button>
      </div>
    </div>
  );
}

function PreferencesTab() {
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-base font-semibold text-text">Preferences</h3>
      <p className="text-sm text-text-dim">No preferences available yet.</p>
    </div>
  );
}
