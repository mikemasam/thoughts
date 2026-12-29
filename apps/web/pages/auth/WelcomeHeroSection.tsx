import { useAuthState } from "@/state/auth.ctx";

export default function WelcomeHeroSection() {
  const auth = useAuthState();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-accent/15 via-accent/10 to-accent/5 border border-accent/20 flex items-center justify-center shadow-sm">
          <span className="material-symbols-outlined !text-4xl text-accent select-none">
            data_thresholding
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-4xl font-extrabold tracking-tight bg-gradient-to-r from-accent to-accent-hover bg-clip-text text-transparent pb-0.5">
            {auth.config.appname}
          </h1>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold text-text/90">
          Workspace for database administrators.
        </h2>
        <div className="flex flex-wrap gap-2 mt-1">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised border border-border/40 text-xs font-semibold text-text select-none hover:bg-surface-overlay hover:border-accent/30 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 cursor-default shadow-xs">
            <span className="material-symbols-outlined text-[16px] text-accent">
              database
            </span>
            PostgreSQL
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised border border-border/40 text-xs font-semibold text-text select-none hover:bg-surface-overlay hover:border-accent/30 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 cursor-default shadow-xs">
            <span className="material-symbols-outlined text-[16px] text-accent">
              database
            </span>
            MySQL
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised border border-border/40 text-xs font-semibold text-text select-none hover:bg-surface-overlay hover:border-accent/30 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 cursor-default shadow-xs">
            <span className="material-symbols-outlined text-[16px] text-accent">
              database
            </span>
            SQLite
          </div>
        </div>
      </div>

      {/* Feature List */}
      <div className="flex flex-col gap-4 mt-2">
        <div className="flex items-start gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-surface-raised border border-border/40 flex items-center justify-center flex-shrink-0">
            <span className="material-symbols-outlined text-accent text-[18px]">
              security
            </span>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text">
              Remembered sign-in
            </h3>
            <p className="text-xs text-text-muted mt-0.5">
              Stay signed in on this device until you log out.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-surface-raised border border-border/40 flex items-center justify-center flex-shrink-0">
            <span className="material-symbols-outlined text-accent text-[18px]">
              terminal
            </span>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text">
              Unified SQL Worksheet
            </h3>
            <p className="text-xs text-text-muted mt-0.5">
              Run complex queries against MySQL, PostgreSQL, and SQLite with
              modern, tabbed workspaces.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-surface-raised border border-border/40 flex items-center justify-center flex-shrink-0">
            <span className="material-symbols-outlined text-accent text-[18px]">
              history
            </span>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text">Query Tracing</h3>
            <p className="text-xs text-text-muted mt-0.5">
              Keep structured history of all queries and tabs.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
