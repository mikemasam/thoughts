import { useEffect } from "react";
import { useAuthState } from "../state/auth.ctx";

export default function AppLayout({ children }: any) {
  const auth = useAuthState();

  useEffect(() => {
    // A sign-in or sign-out in another tab changes the credentials used here too.
    const syncSession = (event: StorageEvent) => {
      if (event.storageArea === localStorage && (event.key === "token" || event.key === null)) {
        window.location.reload();
      }
    };
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, []);

  useEffect(() => {
    void auth.loadConfig();
    void auth.load();
  }, [auth.loadConfig, auth.load]);
  return (
    <div className="h-screen bg-surface">
      {auth.configReady && auth.status !== "unset" && children}
      {auth.configFailed && <div className="grid h-full place-content-center gap-4 text-text">Could not load workspace settings.<button className="text-accent cursor-pointer" onClick={auth.loadConfig}>Retry</button></div>}
    </div>
  );
}
