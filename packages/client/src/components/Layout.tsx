import { useState, useEffect, useCallback, useRef } from "react";
import { Outlet, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Key, Server, Box, GitCompare, BarChart3,
  History, FolderOpen, Settings, Plus, Play, Search, X, Menu, ShieldCheck
} from "lucide-react";
import { isHostedDeployment } from "../lib/runtime";
import { api } from "../lib/api";
import NotificationBell from "./NotificationBell";
import ProfileMenu from "./ProfileMenu";
import { useOptionalSession } from "../auth/SessionContext";

const allNavItems = [
  { to: "/", icon: LayoutDashboard, label: "Dashboard" },
  { to: "/api-keys", icon: Key, label: "API Keys" },
  { to: "/providers", icon: Server, label: "Providers" },
  { to: "/models", icon: Box, label: "Models" },
  { to: "/compare", icon: GitCompare, label: "Compare" },
  { to: "/usage", icon: BarChart3, label: "Usage" },
  { to: "/history", icon: History, label: "History" },
  { to: "/projects", icon: FolderOpen, label: "Projects" },
  { to: "/settings", icon: Settings, label: "Settings" },
];

// The Admin Access screen exists only in the hosted (authenticated) deployment.
const hostedNavItems = isHostedDeployment()
  ? [{ to: "/admin-access", icon: ShieldCheck, label: "Admin Access" }]
  : [];

const bottomNavItems = allNavItems.slice(0, 4);
const moreNavItems = [...allNavItems.slice(4), ...hostedNavItems];

export default function Layout() {
  const [moreOpen, setMoreOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const moreDrawerRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const toastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const session = useOptionalSession();

  // Close drawer on navigation
  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  // Close drawer on Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && moreOpen) {
        setMoreOpen(false);
        moreButtonRef.current?.focus();
      }
    }
    if (moreOpen) {
      document.addEventListener("keydown", handleKeyDown);
      return () => document.removeEventListener("keydown", handleKeyDown);
    }
  }, [moreOpen]);

  // Trap focus within drawer when open
  useEffect(() => {
    if (!moreOpen) return;
    const drawer = moreDrawerRef.current;
    if (!drawer) return;

    const focusableEls = drawer.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled])'
    );
    if (focusableEls.length === 0) return;

    const firstEl = focusableEls[0];
    const lastEl = focusableEls[focusableEls.length - 1];
    firstEl.focus();

    function handleTab(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    }
    drawer.addEventListener("keydown", handleTab);
    return () => drawer.removeEventListener("keydown", handleTab);
  }, [moreOpen]);

  const toggleMore = useCallback(() => {
    setMoreOpen(prev => !prev);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(() => setToast(null), 3000);
  }, []);

  // Real action: run the same lightweight Test All the Dashboard uses
  // (cost safety — no generation), then report the summary.
  const runTestAll = useCallback(async () => {
    if (testingAll) return;
    setTestingAll(true);
    showToast("Test All started (lightweight)…");
    try {
      const results = await api.testAllKeys("lightweight");
      const working = Array.isArray(results) ? results.filter((r: { status?: string }) => r.status === "working").length : 0;
      showToast(`Test All finished — ${working}/${Array.isArray(results) ? results.length : 0} keys working`);
    } catch (e) {
      showToast(e instanceof Error ? `Test All failed: ${e.message}` : "Test All failed");
    } finally {
      setTestingAll(false);
    }
  }, [testingAll, showToast]);

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar - desktop only (xl = 1280px) */}
      <aside className="hidden xl:flex xl:w-64 xl:flex-shrink-0 flex-col border-r border-gray-200 bg-white">
        <div className="flex h-16 flex-shrink-0 items-center gap-3 border-b border-gray-200 px-6">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-600">
            <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-gray-900 truncate">NTK API Tester</h1>
            <p className="text-[10px] text-gray-500">Test. Compare. Build Better.</p>
          </div>
        </div>
        {/* Navigation owns the full sidebar height and scrolls internally on
            unusually short displays — no decorative blocks consume space. */}
        <nav className="flex-1 space-y-1 p-3 overflow-y-auto" aria-label="Main navigation">
          {[...allNavItems, ...hostedNavItems].map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-primary-50 text-primary-700"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`
              }
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      {/* Main content area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Top header */}
        <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-gray-200 bg-white px-4 xl:px-6">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            {/* Mobile logo */}
            <div className="flex xl:hidden items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-600 flex-shrink-0">
                <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
            </div>
            {/* Desktop search */}
            <div className="hidden xl:flex items-center flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search providers, models, projects..."
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-10 pr-4 text-sm placeholder-gray-400 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
                <kbd className="absolute right-3 top-1/2 -translate-y-1/2 rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] text-gray-400">?K</kbd>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              className="btn-primary text-xs px-3 py-2"
              onClick={() => navigate("/api-keys")}
              aria-label="Add API Key"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add API Key</span>
            </button>
            <button
              className="btn-secondary text-xs px-3 py-2 hidden sm:inline-flex disabled:opacity-50"
              onClick={runTestAll}
              disabled={testingAll}
              aria-label="Test all API keys (lightweight)"
            >
              <Play className="h-4 w-4" />
              <span>{testingAll ? "Testing…" : "Test All"}</span>
            </button>
            {session && <NotificationBell />}
            {session && <ProfileMenu />}
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-4 pb-24 xl:p-6 xl:pb-6">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-gray-200 bg-white xl:hidden safe-area-bottom" aria-label="Mobile navigation">
        <div className="flex items-center justify-around px-1 py-1">
          {bottomNavItems.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex flex-1 flex-col items-center gap-0.5 rounded-lg py-2 text-[10px] font-medium transition-colors min-w-0 ${
                  isActive ? "text-primary-600" : "text-gray-500"
                }`
              }
            >
              <Icon className="h-5 w-5 flex-shrink-0" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
          <button
            ref={moreButtonRef}
            onClick={toggleMore}
            aria-expanded={moreOpen}
            aria-controls="more-drawer"
            className="flex flex-1 flex-col items-center gap-0.5 rounded-lg py-2 text-[10px] font-medium text-gray-500 transition-colors min-w-0"
          >
            <Menu className="h-5 w-5 flex-shrink-0" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* More drawer */}
      {moreOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/40 xl:hidden"
            onClick={() => setMoreOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={moreDrawerRef}
            id="more-drawer"
            role="dialog"
            aria-label="More navigation"
            className="fixed bottom-0 left-0 right-0 z-50 xl:hidden bg-white rounded-t-2xl shadow-2xl max-h-[70vh] flex flex-col safe-area-bottom"
          >
            <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-gray-900">More</h2>
              <button
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-2 hover:bg-gray-100"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-2" role="navigation">
              {moreNavItems.map(({ to, icon: Icon, label }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-primary-50 text-primary-700"
                        : "text-gray-700 hover:bg-gray-50"
                    }`
                  }
                >
                  <Icon className="h-5 w-5 flex-shrink-0" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>
        </>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-[100] rounded-lg bg-gray-900 px-4 py-2 text-sm text-white shadow-lg" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
