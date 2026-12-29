import { useEffect } from "react";
import LoadingOverlay from "@/components/loading";
import { useAuthState } from "@/state/auth.ctx";
import { useNavigate } from "react-router-dom";

export default function AuthCheckScreen() {
  const auth = useAuthState();
  const navigate = useNavigate();
  useEffect(() => {
    if (auth.status == "unset") {
      auth.load();
    } else if (auth.status == "valid") {
      navigate("/app");
    } else {
      navigate("/login");
    }
  }, [useAuthState, auth.status]);
  return (
    <div>
      <LoadingOverlay loading />
    </div>
  );
}
