import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import ApiKeys from "./pages/ApiKeys";
import Providers from "./pages/Providers";
import Models from "./pages/Models";
import Compare from "./pages/Compare";
import Usage from "./pages/Usage";
import History from "./pages/History";
import Projects from "./pages/Projects";
import Settings from "./pages/Settings";
import { isHostedDeployment } from "./lib/runtime";

// The sign-in gate is only used on the Firebase Hosting deployment; lazy-load
// it (and the Firebase SDK) so local builds carry none of that code. The
// Admin Access page pulls in the same SDK and is lazy for the same reason.
const HostedAuthGate = lazy(() => import("./auth/AuthGate"));
const AdminAccess = lazy(() => import("./pages/AdminAccess"));

function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/api-keys" element={<ApiKeys />} />
        <Route path="/providers" element={<Providers />} />
        <Route path="/models" element={<Models />} />
        <Route path="/compare" element={<Compare />} />
        <Route path="/usage" element={<Usage />} />
        <Route path="/history" element={<History />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/settings" element={<Settings />} />
        {isHostedDeployment() && (
          <Route
            path="/admin-access"
            element={
              <Suspense
                fallback={
                  <div className="grid min-h-[50vh] place-items-center">
                    <p className="text-sm text-slate-500">Loading…</p>
                  </div>
                }
              >
                <AdminAccess />
              </Suspense>
            }
          />
        )}
      </Route>
    </Routes>
  );
}

export default function App() {
  const routes = <AppRoutes />;

  return (
    <BrowserRouter>
      {isHostedDeployment() ? (
        <Suspense
          fallback={
            <div className="min-h-screen grid place-items-center bg-slate-50">
              <p className="text-sm text-slate-500">Loading…</p>
            </div>
          }
        >
          <HostedAuthGate>{routes}</HostedAuthGate>
        </Suspense>
      ) : (
        routes
      )}
    </BrowserRouter>
  );
}
