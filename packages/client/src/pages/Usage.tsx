import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { BarChart3, TrendingUp, Clock, Zap, CheckCircle2, XCircle } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import type { UsageChartPoint } from "@/lib/api";

export default function Usage() {
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof api.getUsage>> | null>(null);
  const [chartData, setChartData] = useState<UsageChartPoint[]>([]);
  const [recentActivity, setRecentActivity] = useState<Awaited<ReturnType<typeof api.getRecentActivity>>>([]);
  const [upcomingResets, setUpcomingResets] = useState<Awaited<ReturnType<typeof api.getUpcomingResets>>>([]);
  const [loading, setLoading] = useState(true);
  const [activeProject, setActiveProject] = useState("all");

  useEffect(() => { loadUsage(); }, []);

  async function loadUsage() {
    try {
      const [usageData, chart, activity, resets] = await Promise.all([
        api.getUsage(),
        api.getUsageChart().catch(() => [] as UsageChartPoint[]),
        api.getRecentActivity().catch(() => []),
        api.getUpcomingResets().catch(() => []),
      ]);
      setUsage(usageData);
      setChartData(chart);
      setRecentActivity(activity);
      setUpcomingResets(resets);
    } catch (e) {
      console.error("Failed to load usage:", e);
    } finally {
      setLoading(false);
    }
  }

  const totalRequests = usage?.totalRequests || 0;
  const totalTokens = usage?.totalTokens || 0;
  const avgResponseTime = usage?.avgResponseTimeMs || 0;
  const byProvider = usage?.byProvider || {};
  const providerCount = Object.keys(byProvider).length;
  const providerRows = Object.entries(byProvider).map(([name, v]) => ({
    name,
    requests: v.requests,
    tokens: v.tokens,
  }));

  return (
    <div className="space-y-6">
      <div>
        <span className="badge-info">Usage</span>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Usage & History</h1>
        <p className="text-gray-600 text-sm">Track your API usage, costs, and performance over time.</p>
      </div>

      {/* Project tabs - horizontal scroll */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        <button
          onClick={() => setActiveProject("all")}
          className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors flex-shrink-0 ${
            activeProject === "all" ? "bg-primary-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
          }`}>
          All Projects
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="card p-3 sm:p-5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 sm:h-5 sm:w-5 text-primary-600" />
            <span className="text-[10px] sm:text-xs text-gray-500">Total Requests</span>
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{totalRequests.toLocaleString()}</p>
          <p className="text-[10px] sm:text-xs text-gray-500">Last 30 days</p>
        </div>
        <div className="card p-3 sm:p-5">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5 text-green-600" />
            <span className="text-[10px] sm:text-xs text-gray-500">Total Tokens</span>
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{totalTokens.toLocaleString()}</p>
          <p className="text-[10px] sm:text-xs text-gray-500">Across all providers</p>
        </div>
        <div className="card p-3 sm:p-5">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600" />
            <span className="text-[10px] sm:text-xs text-gray-500">Avg Response Time</span>
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{avgResponseTime}ms</p>
          <p className="text-[10px] sm:text-xs text-gray-500">P50 latency</p>
        </div>
        <div className="card p-3 sm:p-5">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 sm:h-5 sm:w-5 text-yellow-600" />
            <span className="text-[10px] sm:text-xs text-gray-500">Providers Tracked</span>
          </div>
          <p className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{providerCount}</p>
          <p className="text-[10px] sm:text-xs text-gray-500">With observed usage</p>
        </div>
      </div>

      {/* Chart */}
      <div className="card">
        <h3 className="mb-4 font-semibold text-gray-900">Request Activity</h3>
        {chartData.length > 0 ? (
          <div className="w-full overflow-hidden">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="date" fontSize={11} tickLine={false} />
                <YAxis fontSize={11} tickLine={false} width={40} />
                <Tooltip />
                <Bar dataKey="requests" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex items-center justify-center py-12 text-sm text-gray-500">
            No chart data available
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Provider Usage Details - Desktop table */}
        <div className="card lg:col-span-2">
          <h3 className="mb-3 font-semibold text-gray-900">Provider Usage Details</h3>
          {/* Desktop table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Requests</th>
                  <th className="px-4 py-3">Tokens</th>
                  <th className="px-4 py-3">Avg Time</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {providerRows.length > 0 ? providerRows.map((p) => (
                  <tr key={p.name} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">{p.name}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{p.requests.toLocaleString()}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{p.tokens.toLocaleString()}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{avgResponseTime}ms</td>
                    <td className="px-4 py-3">
                      <span className="badge badge-success">Active</span>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-gray-500">No provider data</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {/* Mobile cards */}
          <div className="sm:hidden space-y-3">
            {providerRows.length > 0 ? providerRows.map((p) => (
              <div key={p.name} className="rounded-lg border border-gray-100 p-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium text-gray-900 truncate">{p.name}</h4>
                  <span className="badge flex-shrink-0 badge-success">Active</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-gray-500">Requests: </span>
                    <span className="font-medium">{p.requests.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Tokens: </span>
                    <span className="font-medium">{p.tokens.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Avg: </span>
                    <span className="font-medium">{avgResponseTime}ms</span>
                  </div>
                </div>
              </div>
            )) : (
              <p className="text-sm text-gray-500 text-center py-4">No provider data</p>
            )}
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          <div className="card">
            <h3 className="mb-3 font-semibold text-gray-900">Recent Activity</h3>
            {recentActivity.length > 0 ? (
              <div className="space-y-3">
                {recentActivity.slice(0, 5).map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full ${
                      item.status === "pass" ? "bg-green-100" : "bg-red-100"
                    }`}>
                      {item.status === "pass" ? <CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> : <XCircle className="h-3.5 w-3.5 text-red-600" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{item.providerName}</p>
                      <p className="text-xs text-gray-500 truncate">{item.model || item.testType} - {new Date(item.timestamp).toLocaleString()}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500">No recent activity</p>
            )}
          </div>

          <div className="card">
            <h3 className="mb-3 font-semibold text-gray-900">Top Consumers</h3>
            <div className="space-y-2">
              {providerRows.slice(0, 5).map((item) => (
                <div key={item.name} className="flex items-center justify-between gap-2">
                  <span className="text-sm text-gray-700 truncate">{item.name}</span>
                  <span className="text-sm font-medium text-gray-900 flex-shrink-0">{item.requests} reqs</span>
                </div>
              ))}
              {providerRows.length === 0 && (
                <p className="text-sm text-gray-500">No data</p>
              )}
            </div>
          </div>

          <div className="card">
            <h3 className="mb-3 font-semibold text-gray-900">Next Resets</h3>
            <div className="space-y-2">
              {upcomingResets.slice(0, 3).map((item, i) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <span className="text-sm text-gray-700 truncate">{item.providerId}</span>
                  <span className="text-xs text-gray-500 flex-shrink-0">
                    {item.resetAt ? new Date(item.resetAt).toLocaleString() : "—"}
                  </span>
                </div>
              ))}
              {upcomingResets.length === 0 && (
                <p className="text-sm text-gray-500">No upcoming resets</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
