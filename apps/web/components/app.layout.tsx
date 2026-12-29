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
    auth.loadConfig();
    if (auth.status == "unset") {
      auth.load();
    }
  }, [useAuthState, auth.status]);
  return (
    <div className="h-screen bg-surface">
      {auth.status != "unset" && <>{children}</>}
    </div>
  );
}
