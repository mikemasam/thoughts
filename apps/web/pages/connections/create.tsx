import { useSearchParams } from "react-router-dom";
import { useAuthState } from "@/state/auth.ctx";
import ConnectionForm from "./ConnectionForm";

export default function ConnectionCreatePage() {
  const [params] = useSearchParams();
  const requested = params.get("engine");
  const engines = useAuthState(s => s.config.databases);
  const dbtype = requested && engines.includes(requested) ? requested : engines[0];
  return (
    <ConnectionForm key={dbtype} initial={{
      dbtype, sqlitePath: "", name: "", hostname: "localhost", port: "",
      dbname: dbtype === "postgres" ? "postgres" : "", username: "", password: "",
    }} />
  );
}
