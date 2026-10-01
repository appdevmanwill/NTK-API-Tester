import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { GitCompare, Play, RefreshCw } from "lucide-react";
import type { ComparisonResult, ModelPreferenceStrategy } from "@ntk/shared";

export default function Compare() {
  const [keys, setKeys] = useState<Awaited<ReturnType<typeof api.getKeys>>>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [modelPreference, setModelPreference] = useState<ModelPreferenceStrategy>("free_only");
  const [results, setResults] = useState<ComparisonResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  useEffect(() => { loadKeys(); }, []);

  async function loadKeys() {
    try {
      const data = await api.getKeys();
      setKeys(data.filter((k) => k.status === "operational"));
    } catch (e) {
      console.error("Failed to load keys:", e);
    } finally {
      setInitialLoading(false);
    }
  }

  function toggleKey(keyId: string) {
    setSelectedKeys(prev =>
      prev.includes(keyId) ? prev.filter(id => id !== keyId) : [...prev, keyId]
    );
  }

  async function runComparison() {
    if (selectedKeys.length < 2 || !prompt.trim()) return;
    setLoading(true);
    try {
      const data = await api.runComparison({
        keyIds: selectedKeys,
        prompt: prompt.trim(),
        modelPreference,
      });
      setResults(data);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setLoading(false);
    }
  }

  const okResults = results.filter(r => r.ok);
  const avgResponseTime = okResults.length > 0
    ? (okResults.reduce((s, r) => s + (r.responseTimeMs || 0), 0) / okResults.length).toFixed(0)
    : "-";

  const avgTokens = okResults.length > 0
    ? Math.round(okResults.reduce((s, r) => s + (r.totalTokens || 0), 0) / okResults.length)
    : 0;

  const fastestResult = okResults.length > 0
    ? okResults.reduce((fastest, r) => (r.responseTimeMs || Infinity) < (fastest.responseTimeMs || Infinity) ? r : fastest)
    : null;

  /** Short preview of the response (or error) for the results table. */
  function resultPreview(r: ComparisonResult): string {
    if (r.ok) return (r.response || "").slice(0, 20) || "-";
    if (typeof r.error === "string") return r.error.slice(0, 20);
    if (r.error && typeof r.error === "object") return r.error.message.slice(0, 20);
    return "Error";
  }

  return (
    <div className="space-y-6">
      <div>
        <span className="badge-info">Compare</span>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Compare API Providers</h1>
        <p className="text-gray-600 text-sm">Test the same prompt across multiple providers side by side.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <div className="card">
            <h3 className="mb-3 font-semibold text-gray-900">Select Providers</h3>
            <p className="mb-3 text-xs text-gray-500">Choose at least 2 providers to compare</p>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {keys.map(key => (
                <label key={key.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                  selectedKeys.includes(key.id) ? "border-primary-300 bg-primary-50" : "border-gray-200 hover:bg-gray-50"
                }`}>
                  <input
                    type="checkbox"
                    checked={selectedKeys.includes(key.id)}
                    onChange={() => toggleKey(key.id)}
                    className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{key.friendlyName}</p>
                    <p className="text-xs text-gray-500 truncate">{key.providerId}</p>
                  </div>
                </label>
              ))}
              {keys.length === 0 && !initialLoading && (
                <p className="text-sm text-gray-500">No operational API keys found</p>
              )}
            </div>
          </div>

          <div className="card">
            <h3 className="mb-3 font-semibold text-gray-900">Model Preference</h3>
            <select className="select-field" value={modelPreference} onChange={(e) => setModelPreference(e.target.value as ModelPreferenceStrategy)}>
              <option value="free_only">Free models only</option>
              <option value="paid_only">Paid models only</option>
              <option value="provider_default">Best available</option>
            </select>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-2 min-w-0">
          <div className="card">
            <h3 className="mb-3 font-semibold text-gray-900">Test Prompt</h3>
            <textarea
              className="input-field min-h-[100px]"
              placeholder="Enter a prompt to test across all selected providers..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-gray-500">
                {selectedKeys.length} provider{selectedKeys.length !== 1 ? "s" : ""} selected
              </p>
              <button
                onClick={runComparison}
                disabled={loading || selectedKeys.length < 2 || !prompt.trim()}
                className="btn-primary w-full sm:w-auto"
              >
                {loading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Run Comparison
              </button>
            </div>
          </div>

          {results.length > 0 && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="card text-center">
                  <p className="text-xs text-gray-500">Fastest Response</p>
                  <p className="mt-1 text-lg font-bold text-gray-900">
                    {fastestResult?.responseTimeMs ? `${fastestResult.responseTimeMs}ms` : "-"}
                  </p>
                  <p className="text-xs text-primary-600 truncate">{fastestResult?.providerName}</p>
                </div>
                <div className="card text-center">
                  <p className="text-xs text-gray-500">Avg Response Time</p>
                  <p className="mt-1 text-lg font-bold text-gray-900">{avgResponseTime}ms</p>
                </div>
                <div className="card text-center">
                  <p className="text-xs text-gray-500">Avg Tokens Used</p>
                  <p className="mt-1 text-lg font-bold text-gray-900">{avgTokens}</p>
                </div>
              </div>

              <div className="hidden sm:block card overflow-x-auto">
                <h3 className="mb-3 font-semibold text-gray-900">Results</h3>
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <th className="px-4 py-3">Provider</th>
                      <th className="px-4 py-3">Model</th>
                      <th className="px-4 py-3">Response Time</th>
                      <th className="px-4 py-3">Tokens</th>
                      <th className="px-4 py-3">Response</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {results.map((r, i) => (
                      <tr key={i} className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-sm font-medium text-gray-900">{r.providerName}</td>
                        <td className="px-4 py-3 text-sm text-gray-600 truncate max-w-[120px]">{r.modelName}</td>
                        <td className="px-4 py-3 text-sm text-gray-600">{r.ok ? `${r.responseTimeMs}ms` : "Failed"}</td>
                        <td className="px-4 py-3 text-sm text-gray-600">{r.totalTokens || "-"}</td>
                        <td className="px-4 py-3">
                          <span className={`badge ${r.ok ? "badge-success" : "badge-error"}`} title={r.ok ? r.response : undefined}>
                            {resultPreview(r)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="sm:hidden space-y-3">
                <h3 className="font-semibold text-gray-900">Results</h3>
                {results.map((r, i) => (
                  <div key={i} className="card">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 truncate">{r.providerName}</p>
                        <p className="text-xs text-gray-500 truncate">{r.modelName}</p>
                      </div>
                      <span className={`badge flex-shrink-0 ${r.ok ? "badge-success" : "badge-error"}`}>
                        {r.ok ? "ok" : "Failed"}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-gray-500">Time: </span>
                        <span className="font-medium text-gray-900">{r.ok ? `${r.responseTimeMs}ms` : "N/A"}</span>
                      </div>
                      <div>
                        <span className="text-gray-500">Tokens: </span>
                        <span className="font-medium text-gray-900">{r.totalTokens || "-"}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {results.length === 0 && !loading && (
            <div className="card flex flex-col items-center justify-center py-12 text-center">
              <GitCompare className="h-12 w-12 text-gray-300" />
              <h3 className="mt-4 text-lg font-medium text-gray-900">Ready to Compare</h3>
              <p className="mt-1 text-sm text-gray-500">Select at least 2 providers and enter a prompt to get started.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
