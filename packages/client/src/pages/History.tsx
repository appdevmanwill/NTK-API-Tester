import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import { Search } from "lucide-react";

export default function History() {
  const [history, setHistory] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    try {
      const [historyData, statsData] = await Promise.all([
        api.getTestHistory(),
        api.getTestStats().catch(() => null),
      ]);
      setHistory(historyData);
      setStats(statsData);
    } catch (e) {
      console.error("Failed to load history:", e);
    } finally {
      setLoading(false);
    }
  }

  const filtered = history.filter(item => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!item.providerName?.toLowerCase().includes(q) && !item.modelName?.toLowerCase().includes(q)) return false;
    }
    if (filterStatus !== "all" && item.status !== filterStatus) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div>
        <span className="badge-info">History</span>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Test History</h1>
        <p className="text-gray-600 text-sm">View all past test results and their details.</p>
      </div>
      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="card text-center p-3 sm:p-5"><p className="text-[10px] sm:text-xs text-gray-500">Total Tests</p><p className="mt-1 text-xl sm:text-2xl font-bold text-gray-900">{stats.total || 0}</p></div>
          <div className="card text-center p-3 sm:p-5"><p className="text-[10px] sm:text-xs text-gray-500">Passed</p><p className="mt-1 text-xl sm:text-2xl font-bold text-green-600">{stats.passed || 0}</p></div>
          <div className="card text-center p-3 sm:p-5"><p className="text-[10px] sm:text-xs text-gray-500">Failed</p><p className="mt-1 text-xl sm:text-2xl font-bold text-red-600">{stats.failed || 0}</p></div>
          <div className="card text-center p-3 sm:p-5"><p className="text-[10px] sm:text-xs text-gray-500">Avg Response</p><p className="mt-1 text-xl sm:text-2xl font-bold text-gray-900">{stats.avgResponseTimeMs || stats.avgResponseTime || 0}ms</p></div>
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input type="text" placeholder="Search by provider or model..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="input-field pl-10" />
        </div>
        <select className="select-field w-full sm:w-auto" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="all">All Status</option>
          <option value="pass">Passed</option>
          <option value="fail">Failed</option>
        </select>
      </div>
      <div className="hidden sm:block card overflow-x-auto">
        <table className="w-full">
          <thead><tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
            <th className="px-4 py-3">Provider</th><th className="px-4 py-3">Model</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Time</th><th className="px-4 py-3">Date</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.map((item) => (
              <tr key={item.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 text-sm font-medium text-gray-900">{item.providerName}</td>
                <td className="px-4 py-3 text-sm text-gray-600 truncate max-w-[120px]">{item.modelName}</td>
                <td className="px-4 py-3"><StatusBadge status={item.status === "pass" ? "operational" : "auth_failed"} /></td>
                <td className="px-4 py-3 text-sm text-gray-600">{item.responseTimeMs || item.responseTime || "-"}ms</td>
                <td className="px-4 py-3 text-sm text-gray-500">{item.createdAt}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && !loading && <div className="py-12 text-center text-sm text-gray-500">No test history found</div>}
      </div>
      <div className="sm:hidden space-y-3">
        {filtered.length === 0 && !loading ? (
          <div className="card flex flex-col items-center justify-center py-12 text-center"><p className="text-sm text-gray-500">No test history found</p></div>
        ) : filtered.map((item) => (
          <div key={item.id} className="card">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><h3 className="text-sm font-semibold text-gray-900 truncate">{item.providerName}</h3><p className="text-xs text-gray-500 truncate">{item.modelName}</p></div>
              <StatusBadge status={item.status === "pass" ? "operational" : "auth_failed"} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div><span className="text-gray-500">Time: </span><span className="font-medium">{item.responseTimeMs || item.responseTime || "-"}ms</span></div>
              <div><span className="text-gray-500">Date: </span><span className="font-medium truncate">{item.createdAt}</span></div>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-center text-gray-500">Showing {filtered.length} of {history.length} test results</p>
    </div>
  );
}
