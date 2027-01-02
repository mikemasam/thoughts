import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";

const destinations = [
  ["connections", "database", "Connections"],
  ["sessions", "code", "Saved queries"],
  ["activity", "monitoring", "Activity"],
  ["settings", "settings", "Settings"],
];

export const primaryAction = "!rounded-lg !border-transparent !bg-blue-600 !px-4 !py-2 !text-white hover:!bg-blue-500 font-medium";
export const secondaryAction = "!rounded-lg !px-4 !py-2";

interface PageProps {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}

export default function PageLayout({ children, title, description, action }: PageProps) {

  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-surface text-text">
      <header className="flex shrink-0 items-center gap-4 border-y border-border px-4 @3xl:px-8">
        <nav aria-label="Workspace" className="flex min-w-0 gap-5 overflow-x-auto">
          {destinations.map(([path, icon, label]) => (
            <NavLink key={path} to={"/app/" + path} className={({isActive}) =>
              "flex items-center gap-2 whitespace-nowrap border-b-2 py-3 text-sm font-medium transition-colors " +
              (isActive ? "border-accent text-accent" : "border-transparent text-text-muted hover:text-text")}>
              <span aria-hidden className="material-symbols-outlined !hidden @2xl:!inline !text-lg">{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>
        <Link to="/app" aria-label="Close page" title="Close page" className="ml-auto flex rounded-md p-1 text-text-muted hover:bg-surface-overlay">
          <span aria-hidden className="material-symbols-outlined !text-xl">close</span>
        </Link>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-6xl flex-col px-4 py-6 @3xl:px-8 @3xl:py-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              {description && <p className="mt-2 text-sm text-text-muted">{description}</p>}
            </div>
            {action}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
