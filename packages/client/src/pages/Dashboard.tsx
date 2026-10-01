import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import QuotaBar from "@/components/QuotaBar";
import ProviderIcon from "@/components/ProviderIcon";
import { Play, Box, MoreHorizontal, TrendingUp, Zap, AlertTriangle, CheckCircle2, XCircle, Clock, Loader2, RefreshCw } from "lucide-react";

interface TestAllResult {
  keyId: string;
  providerId: string;
  status: string;
  error?: string;
}

interface RefreshProgress {
  keyId: string;
  status: "pending" | "refreshing" | "done" | "error";
  counts?: { free: number; paid: number; total: number };
  error?: string;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [keys, setKeys] = useState<any[]>([]);
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [upcomingResets, setUpcomingResets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [testingAll, setTestingAll] = useState(false);
  const [testAllResults, setTestAllResults] = useState<TestAllResult[] | null>(null);

  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshResults, setRefreshResults] = useState<RefreshProgress[]>([]);

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    try {
      const [keysData, activity, resets] = await Promise.all([
        api.getKeys(),
        api.getRecentActivity().catch(() => []),
        api.getUpcomingResets().catch(() => []),
      ]);
      setKeys(keysData);
      setRecentActivity(activity);
      setUpcomingResets(resets);
    } catch (e) {
      console.error("Failed to load dashboard:", e);
    } finally {
      setLoading(false);
    }
  }

  async function handleTestKey(id: string) {
    try {
      await api.testKey(id, "lightweight");
      loadData();
    } catch (e: any) {
      alert("Test failed: " + e.message);
    }
  }

  async function handleTestAllKeys() {
    setTestingAll(true);
    setTestAllResults(null);
    try {
      // Cost safety: Test All always runs in lightweight mode (no generation).
      const results = await api.testAllKeys("lightweight");
      setTestAllResults(results);
      await loadData();
    } catch (e: any) {
      alert("Test all failed: " + e.message);
    } finally {
      setTestingAll(false);
    }
  }

  async function handleRefreshAllModels() {
    setRefreshingAll(true);
    const progress: RefreshProgress[] = keys.map((k) => ({ keyId: k.id, status: "pending" }));
    setRefreshResults(progress);

    const successfulKeys = keys.filter((k) => k.status === "operational");
    const keysToRefresh = successfulKeys.length > 0 ? successfulKeys : keys;

    let idx = 0;
    for (const k of keysToRefresh) {
      setRefreshResults((prev) =>
        prev.map((r) => (r.keyId === k.id ? { ...r, status: "refreshing" } : r))
      );
      try {
        const result = await api.refreshModels(k.id);
        setRefreshResults((prev) =>
          prev.map((r) =>
            r.keyId === k.id
              ? { ...r, status: "done", counts: result.counts }
              : r
          )
        );
      } catch (e: any) {
        setRefreshResults((prev) =>
          prev.map((r) =>
            r.keyId === k.id ? { ...r, status: "error", error: e.message } : r
          )
        );
      }
      idx++;
    }

    await loadData();
    setRefreshingAll(false);
  }

  const totalKeys = keys.length;
  const working = keys.filter((k) => k.status === "operational").length;
  const limited = keys.filter((k) => k.status === "quota_limited" || k.status === "rate_limited").length;
  const failed = keys.filter(
    (k) =>
      k.status === "invalid_key" ||
      k.status === "auth_failed" ||
      k.status === "unknown_error" ||
      k.status === "provider_down" ||
      k.status === "rate_limited" ||
      k.status === "quota_limited"
  ).length;
  const freeModels = keys.reduce((sum, k) => sum + (k.freeModelCount || 0), 0);
  const paidModels = keys.reduce((sum, k) => sum + (k.paidModelCount || 0), 0);

  const testPassCount = testAllResults?.filter((r) => r.status === "operational").length ?? 0;
  const testFailCount = testAllResults?.filter((r) => r.status !== "operational").length ?? 0;

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-primary-50 to-blue-50 p-4 sm:p-6">
        <div className="relative z-10">
          <span className="badge-info mb-3">Simple API Testing for Everyone</span>
          <h1 className="mt-2 text-xl font-bold text-gray-900 sm:text-2xl">
            Know which APIs work, what they can access, and when their limits reset.
          </h1>
          <p className="mt-1 text-sm text-gray-600 sm:text-base">
            Test your API keys, explore available models, and keep track of your usage - all in one place.
          </p>
        </div>
        <div className="absolute right-6 top-6 hidden text-primary-200 opacity-50 xl:block">
          <span className="text-4xl italic">AI made simple</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-6">
        <MetricCard icon={<KeyIcon className="h-5 w-5 text-primary-600" />} label="Total API Keys" value={totalKeys} subtitle={`${totalKeys} total`} />
        <MetricCard icon={<CheckCircle2 className="h-5 w-5 text-green-600" />} label="Working" value={working} subtitle={`${totalKeys ? Math.round((working / totalKeys) * 100) : 0}% success rate`} />
        <MetricCard icon={<AlertTriangle className="h-5 w-5 text-yellow-600" />} label="Limited" value={limited} subtitle="Needs attention" />
        <MetricCard icon={<XCircle className="h-5 w-5 text-red-600" />} label="Failed" value={failed} subtitle="Check credentials" />
        <MetricCard icon={<Box className="h-5 w-5 text-purple-600" />} label="Free Models" value={freeModels} subtitle="Across all providers" />
        <MetricCard icon={<TrendingUp className="h-5 w-5 text-blue-600" />} label="Paid Models" value={paidModels} subtitle="Across all providers" />
      </div>

      <div className="flex flex-col gap-6 xl:flex-row">
        <div className="flex-1 min-w-0">
          <div className="mb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-gray-900">Your API Keys</h2>
                <p className="text-sm text-gray-500 truncate">Manage and test your API keys from all providers</p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={handleTestAllKeys}
                  disabled={testingAll || keys.length === 0}
                  className="btn-primary text-xs flex items-center gap-1.5"
                >
                  {testingAll ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  {testingAll ? "Testing..." : "Test All Keys"}
                </button>
                <button
                  onClick={handleRefreshAllModels}
                  disabled={refreshingAll || keys.length === 0}
                  className="btn-secondary text-xs flex items-center gap-1.5"
                >
                  {refreshingAll ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {refreshingAll ? "Refreshing..." : "Refresh All Models"}
                </button>
              </div>
            </div>
          </div>

          {testAllResults && (
            <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-gray-900">Test All Results</h3>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-green-600">
                    <CheckCircle2 className="h-3 w-3" /> {testPassCount} passed
                  </span>
                  {testFailCount > 0 && (
                    <span className="flex items-center gap-1 text-red-600">
                      <XCircle className="h-3 w-3" /> {testFailCount} failed
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {testAllResults.map((r) => {
                  const key = keys.find((k) => k.id === r.keyId);
                  return (
                    <div key={r.keyId} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <ProviderIcon providerId={r.providerId} size="sm" />
                        <span className="truncate font-medium text-gray-700">
                          {key?.friendlyName || r.providerId}
                        </span>
                        <span className="text-gray-400 truncate">{key?.maskedKey}</span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {r.status === "operational" ? (
                          <span className="flex items-center gap-1 text-green-600">
                            <CheckCircle2 className="h-3 w-3" /> Operational
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-red-600">
                            <XCircle className="h-3 w-3" /> {r.error || "Error"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {refreshResults.length > 0 && (
            <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Refresh All Models Progress</h3>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {refreshResults.map((r) => {
                  const key = keys.find((k) => k.id === r.keyId);
                  return (
                    <div key={r.keyId} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <ProviderIcon providerId={key?.providerId || ""} size="sm" />
                        <span className="truncate font-medium text-gray-700">
                          {key?.friendlyName || r.keyId}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {r.status === "pending" && <span className="text-gray-400">Waiting...</span>}
                        {r.status === "refreshing" && (
                          <span className="flex items-center gap-1 text-blue-600">
                            <Loader2 className="h-3 w-3 animate-spin" /> Refreshing
                          </span>
                        )}
                        {r.status === "done" && r.counts && (
                          <span className="flex items-center gap-1 text-green-600">
                            <CheckCircle2 className="h-3 w-3" /> {r.counts.free} free / {r.counts.paid} paid
                          </span>
                        )}
                        {r.status === "error" && (
                          <span className="flex items-center gap-1 text-red-600">
                            <XCircle className="h-3 w-3" /> {r.error || "Failed"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {keys.length === 0 ? (
            <div className="card flex flex-col items-center justify-center py-12 text-center">
              <KeyIcon className="h-12 w-12 text-gray-300" />
              <h3 className="mt-4 text-lg font-medium text-gray-900">No API Keys Yet</h3>
              <p className="mt-1 text-sm text-gray-500">Add your first API key to get started.</p>
              <button onClick={() => navigate("/api-keys")} className="btn-primary mt-4">+ Add API Key</button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {keys.map((key) => (
                <ApiKeyCard key={key.id} apiKey={key} onTest={handleTestKey} onModels={(id) => navigate("/models")} />
              ))}
            </div>
          )}
        </div>

        <div className="w-full space-y-4 xl:w-80 xl:flex-shrink-0">
          <div className="card">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">Recent Activity</h3>
              <button onClick={() => navigate("/history")} className="text-xs text-primary-600 hover:text-primary-700">View all</button>
            </div>
            {recentActivity.length === 0 ? (
              <p className="text-sm text-gray-500">No recent activity</p>
            ) : (
              <div className="space-y-3">
                {recentActivity.slice(0, 5).map((item: any, i: number) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full ${item.status === "operational" ? "bg-green-100" : "bg-red-100"}`}>
                      {item.status === "operational" ? <CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> : <XCircle className="h-3.5 w-3.5 text-red-600" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{item.message}</p>
                      <p className="text-xs text-gray-500 truncate">{item.detail}</p>
                    </div>
                    <span className="text-xs text-gray-400 whitespace-nowrap flex-shrink-0">{item.timeAgo}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">Upcoming Resets</h3>
            </div>
            {upcomingResets.length === 0 ? (
              <p className="text-sm text-gray-500">No upcoming resets</p>
            ) : (
              <div className="space-y-3">
                {upcomingResets.map((item: any, i: number) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ProviderIcon providerId={item.providerId || "custom-provider"} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{item.providerName}</p>
                        <p className="text-xs text-gray-500 truncate">{item.resetText}</p>
                      </div>
                    </div>
                    {item.quotaPercent !== null && (
                      <QuotaBar remaining={item.quotaPercent} size={32} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card border-primary-200 bg-primary-50">
            <div className="flex items-start gap-3">
              <Zap className="h-5 w-5 text-primary-600 mt-0.5 flex-shrink-0" />
              <div className="min-w-0">
                <h3 className="font-medium text-primary-900">Tips for better results</h3>
                <p className="mt-1 text-sm text-primary-700">Try comparing models across providers to find the best one for your use case.</p>
                <button onClick={() => navigate("/compare")} className="mt-2 text-xs font-medium text-primary-600 hover:text-primary-700">Open Compare</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ icon, label, value, subtitle }: { icon: React.ReactNode; label: string; value: number; subtitle?: string }) {
  return (
    <div className="card p-3 sm:p-5">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-[10px] text-gray-500 sm:text-xs">{label}</span>
      </div>
      <p className="mt-2 text-xl font-bold text-gray-900 sm:text-2xl">{value}</p>
      {subtitle && <p className="text-[10px] text-gray-500 sm:text-xs truncate">{subtitle}</p>}
    </div>
  );
}

function KeyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
    </svg>
  );
}

function ApiKeyCard({ apiKey, onTest, onModels }: { apiKey: any; onTest: (id: string) => void; onModels: (id: string) => void }) {
  return (
    <div className="card hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <ProviderIcon providerId={apiKey.providerId} />
          <div className="min-w-0">
            <h3 className="font-semibold text-gray-900 truncate">{apiKey.friendlyName || apiKey.providerId}</h3>
            <p className="text-xs text-gray-500 truncate">{apiKey.maskedKey}</p>
          </div>
        </div>
        <StatusBadge status={apiKey.status} />
      </div>

      <div className="mt-4 flex items-center justify-between">
        <div className="text-center">
          <p className="text-lg font-bold text-gray-900">{apiKey.freeModelCount || 0}</p>
          <p className="text-xs text-gray-500">Free Models</p>
        </div>
        <div className="text-center">
          <p className="text-lg font-bold text-gray-900">{apiKey.paidModelCount || 0}</p>
          <p className="text-xs text-gray-500">Paid Models</p>
        </div>
        <QuotaBar remaining={apiKey.quotaRemaining} />
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
        <span className="flex items-center gap-1 min-w-0">
          <Clock className="h-3 w-3 flex-shrink-0" />
          <span className="truncate">{apiKey.quotaResetAt ? `Resets ${apiKey.quotaResetAt}` : "No reset info"}</span>
        </span>
        <span className="truncate ml-2">
          {apiKey.lastTestedAt ? `Tested ${new Date(apiKey.lastTestedAt).toLocaleDateString()}` : "Never tested"}
        </span>
      </div>

      <div className="mt-4 flex gap-2">
        <button onClick={() => onTest(apiKey.id)} className="btn-primary flex-1 text-xs py-1.5">
          <Play className="h-3 w-3" /> Test
        </button>
        <button onClick={() => onModels(apiKey.id)} className="btn-secondary flex-1 text-xs py-1.5">
          <Box className="h-3 w-3" /> Models
        </button>
        <button className="btn-secondary px-2 py-1.5">
          <MoreHorizontal className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
