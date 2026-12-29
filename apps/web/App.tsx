import "material-symbols/outlined.css";
import { useNotification } from "./components/notification/notification.ctx";
import { HashRouter, Link, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useAuthState } from "./state/auth.ctx";
import QueryScreen from "./pages/query/query.screen";
import NotificationFloat, {
  NotificationFloatService,
} from "./components/notification/NotificationFloat";
import AuthCheckScreen from "@/pages/auth/auth.check.page";
import AuthScreen from "@/pages/auth/auth.page";
import AppLayout from "./components/app.layout";
import UpdateNotice from "./components/UpdateNotice";
import SettingsPage from "./pages/settings";
import ConnectionsPage from "./pages/connections";
import ConnectionCreatePage from "./pages/connections/create";
import ConnectionEditPage from "./pages/connections/edit";
import PageLayout from "./components/PageLayout";
import SessionsPage from "./pages/sessions";

export default function App() {
  const _ = useNotification();
  const signedIn = useAuthState((state) => state.status === "valid");
  return (
    <AppLayout>
      <HashRouter>
        <Routes>
          <Route path="/" element={<AuthCheckScreen />} />
          <Route
            path="/login"
            element={signedIn ? <Navigate to="/app" replace /> : <AuthScreen />}
          />

          <Route
            path="/app"
            element={signedIn ? <RouteLayout /> : <Navigate to="/login" replace />}
          >
            <Route path="settings" element={<SettingsPage />} />
            <Route path="connections" element={<ConnectionsPage />} />
            <Route
              path="connections/create"
              element={<ConnectionCreatePage />}
            />
            <Route path="connections/edit" element={<ConnectionEditPage />} />
            <Route path="sessions" element={<SessionsPage />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </HashRouter>
      <NotificationFloat />
      <NotificationFloatService />
      <UpdateNotice />
    </AppLayout>
  );
}

function RouteLayout() {
  return (
    <>
      <QueryScreen />
      <Outlet />
    </>
  );
}
function NotFound() {
  return (
    <PageLayout title="Not Found">
      <div className="text-text">
        <p>The page you're looking for doesn't exist.</p>
        <Link to="/app">Go Home</Link>
      </div>
    </PageLayout>
  );
}
