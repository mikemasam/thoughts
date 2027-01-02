import { useQueryManagerState } from "@/state/ctx";
import { useAuthState } from "@/state/auth.ctx";
import PageLayout from "@/components/PageLayout";

export default function SettingsPage() {
  const theme = useQueryManagerState(s => s.theme);
  const setTheme = useQueryManagerState(s => s.setTheme);
  const user = useAuthState(s => s.user);
  return (
    <PageLayout title="Settings" description="Manage the appearance of your workspace on this device.">
      <section className="grid gap-6 border-y border-border py-8 @2xl:grid-cols-[1fr_2fr]">
        <div>
          <h2 className="font-semibold">Appearance</h2>
          <p className="mt-2 text-sm text-text-muted">Theme changes apply immediately.</p>
        </div>
        <div className="grid max-w-2xl grid-cols-2 gap-4">
          {(["light", "dark"] as const).map(mode => (
            <button key={mode} aria-pressed={theme === mode} onClick={() => setTheme(mode)}
              className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${theme === mode ? "border-accent bg-accent/5 ring-1 ring-accent" : "border-border hover:bg-surface-raised"}`}>
              <div aria-hidden className={`overflow-hidden rounded-lg border border-slate-500/20 ${mode === "dark" ? "bg-[#0d1117] text-slate-300" : "bg-white text-slate-700"}`}>
                <div className="flex gap-1 bg-slate-400/15 p-2.5">
                  {[1,2,3].map(i => <span key={i} className="size-1.5 rounded-full bg-slate-400/65" />)}
                </div>
                <div className="flex h-24 sm:h-32">
                  <div className="w-1/4 space-y-2 bg-slate-400/10 p-2">
                    {[1,2,3,4].map(i => <div key={i} className="h-1.5 rounded bg-slate-400/40" />)}
                  </div>
                  <div className="flex-1 p-3 font-mono text-[11px]">
                    <p><span className="text-blue-500">SELECT</span> *</p>
                    <p><span className="text-blue-500">FROM</span> sales</p>
                    <div className="mt-3 h-7 border-y border-slate-400/40 bg-slate-400/10" />
                  </div>
                </div>
              </div>
              <span className="flex items-center gap-2 px-1 pt-3 pb-1 text-sm font-medium capitalize">
                <span aria-hidden className="material-symbols-outlined !text-lg">{mode === "dark" ? "dark_mode" : "light_mode"}</span>
                {mode}
                {theme === mode && <span aria-hidden className="material-symbols-outlined ml-auto !text-lg text-accent">check_circle</span>}
              </span>
            </button>
          ))}
        </div>
      </section>
      {user && <section className="grid gap-6 border-b border-border py-8 @2xl:grid-cols-[1fr_2fr]">
        <h2 className="font-semibold">Local account</h2>
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-full bg-accent/10 font-semibold uppercase text-accent">{user.name.slice(0,1)}</span>
          <div className="min-w-0 break-words text-sm"><p className="font-medium">{user.name}</p><p className="text-text-muted">{user.email}</p></div>
        </div>
      </section>}
    </PageLayout>
  );
}
