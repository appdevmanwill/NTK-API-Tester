import { useEffect, useState } from "react";
import { api, type ProviderModelDto } from "@/lib/api";
import ProviderIcon from "@/components/ProviderIcon";
import StatusBadge from "@/components/StatusBadge";
import { Search, RefreshCw, Play, Box } from "lucide-react";
import type { ModelTestResult } from "@ntk/shared";

type PricingTab = "free" | "paid" | "unknown";

/**
 * Protocols whose request shape the generic Test Model prompt cannot
 * represent (matches the server-side guard in the Zen adapter). Testing is
 * disabled for these models instead of sending an invalid request.
 */
const GENERIC_TEST_UNSUPPORTED_PROTOCOLS = ["systemone", "google", "unknown", "embeddings"];

function genericTestSupported(endpointProtocol: string | null): boolean {
  return !GENERIC_TEST_UNSUPPORTED_PROTOCOLS.includes(endpointProtocol ?? "unknown");
}

export default function Models() {
  const [keys, setKeys] = useState<Awaited<ReturnType<typeof api.getKeys>>>([]);
  const [selectedKeyId, setSelectedKeyId] = useState<string>("");
  const [models, setModels] = useState<ProviderModelDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<PricingTab>("free");
  const [searchQuery, setSearchQuery] = useState("");
  const [testResults, setTestResults] = useState<Record<string, ModelTestResult>>({});
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [refreshInfo, setRefreshInfo] = useState<{ refreshedAt: string; counts: { free: number; paid: number; unknown: number; total: number } } | null>(null);

  useEffect(() => { loadKeys(); }, []);
  useEffect(() => { if (selectedKeyId) loadModels(selectedKeyId); }, [selectedKeyId]);

  async function loadKeys() {
    try {
      const data = await api.getKeys();
      setKeys(data);
      if (data.length > 0 && !selectedKeyId) setSelectedKeyId(data[0].id);
    } catch (e) {
      console.error("Failed to load keys:", e);
    } finally {
      setLoading(false);
    }
  }

  async function loadModels(keyId: string) {
    setModelsLoading(true);
    setRefreshInfo(null);
    try {
      const data = await api.getModels(keyId);
      setModels(data);
    } catch (e) {
      console.error("Failed to load models:", e);
    } finally {
      setModelsLoading(false);
    }
  }

  async function handleRefresh() {
    if (!selectedKeyId) return;
    setModelsLoading(true);
    try {
      const data = await api.refreshModels(selectedKeyId);
      // The server serializes persisted rows (DTO shape) even though the
      // declared response type carries NormalizedModel.
      setModels(data.models as unknown as ProviderModelDto[]);
      setRefreshInfo({ refreshedAt: data.refreshedAt, counts: data.counts });
    } catch (e) {
      console.error("Failed to refresh models:", e);
    } finally {
      setModelsLoading(false);
    }
  }

  async function handleTestModel(modelId: string) {
    if (!selectedKeyId || testingModelId) return;
    setTestingModelId(modelId);
    try {
      const target = models.find(m => m.modelId === modelId);
      const controlledFreeTest = selectedKey?.providerId === 'openrouter' && target?.pricingClassification === 'free';
      const result: ModelTestResult = await api.testModel(selectedKeyId, modelId, controlledFreeTest ? {
        prompt: 'Reply with exactly: NTK OPENROUTER OK', maxTokens: 32, zeroCostOnly: true,
      } : undefined);
      setTestResults(prev => ({ ...prev, [modelId]: result }));
      if (result.ok) await loadModels(selectedKeyId);
    } catch (e: any) {
      setTestResults(prev => ({
        ...prev,
        [modelId]: { 
          keyId: selectedKeyId, 
          providerId: "", 
          modelId, 
          ok: false, 
          responsePreview: null, 
          responseTimeMs: 0, 
          inputTokens: null, 
          outputTokens: null, 
          totalTokens: null, 
          estimatedCost: null, 
          pricingClassification: "unknown", 
          quota: null, 
          error: { message: e.message, code: "unknown", httpStatus: 0, retryable: false }, 
          observedUsagePersisted: false, 
          testHistoryPersisted: false 
        },
      }));
    } finally {
      setTestingModelId(null);
    }
  }

  const selectedKey = keys.find(k => k.id === selectedKeyId);
  const freeModels = models.filter(m => m.pricingClassification === "free");
  const paidModels = models.filter(m => m.pricingClassification === "paid");
  const unknownModels = models.filter(m => m.pricingClassification === "unknown");

  const tabModels = activeTab === "free" ? freeModels : activeTab === "paid" ? paidModels : unknownModels;
  const displayedModels = tabModels.filter(m =>
    !searchQuery || m.modelName?.toLowerCase().includes(searchQuery.toLowerCase()) || m.modelId?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  function classificationBadge(classification: string) {
    if (classification === "free") return <span className="badge badge-success">Free</span>;
    if (classification === "paid") return <span className="badge badge-warning">Paid</span>;
    return <span className="badge badge-info">Unknown</span>;
  }

  function pricingDisplay(model: ProviderModelDto) {
    if (model.inputPricePerMillionTokens != null) return `$${model.inputPricePerMillionTokens}/1M in`;
    if (model.pricingClassification === "free") return "Free";
    return "Unknown";
  }

  function protocolLabel(protocol: string | null): string {
    switch (protocol) {
      case "systemone": return "SystemOne";
      case "google": return "Google";
      case "responses": return "Responses";
      case "messages": return "Messages";
      case "generate_content": return "Gemini Generate Content";
      case "chat_completions": return "Chat Completions";
      default: return "Unknown protocol";
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <span className="badge-info">Models</span>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Provider Models</h1>
        <p className="text-gray-600 text-sm">View available models from your connected API providers.</p>
      </div>

      {/* Provider selector + info */}
      <div className="card">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <select className="select-field w-full" value={selectedKeyId} onChange={(e) => setSelectedKeyId(e.target.value)}>
              <option value="">Select a provider...</option>
              {keys.map(k => (
                <option key={k.id} value={k.id}>
                  {k.friendlyName || k.providerId}
                </option>
              ))}
            </select>
          </div>
          <button onClick={handleRefresh} disabled={!selectedKeyId || modelsLoading} className="btn-secondary w-full sm:w-auto">
            <RefreshCw className={`h-4 w-4 ${modelsLoading ? "animate-spin" : ""}`} /> Refresh Models
          </button>
        </div>

        {selectedKey && (
          <div className="mt-4 flex items-center gap-4 py-4 border-t border-gray-100">
            <ProviderIcon providerId={selectedKey.providerId} size="lg" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-gray-900 truncate">{selectedKey.friendlyName || selectedKey.providerId}</h2>
              <p className="text-sm text-gray-500 truncate">{selectedKey.maskedKey}</p>
            </div>
            <StatusBadge status={selectedKey.status} />
          </div>
        )}

        {refreshInfo && (
          <div className="mt-3 text-xs text-gray-500 border-t border-gray-100 pt-3">
            Refreshed {new Date(refreshInfo.refreshedAt).toLocaleString()} — {refreshInfo.counts.free} free, {refreshInfo.counts.paid} paid, {refreshInfo.counts.unknown} unknown ({refreshInfo.counts.total} total)
          </div>
        )}
      </div>

      {/* Three tabs + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex rounded-lg border border-gray-200 bg-gray-50 p-1">
          {(["free", "paid", "unknown"] as PricingTab[]).map(tab => {
            const count = tab === "free" ? freeModels.length : tab === "paid" ? paidModels.length : unknownModels.length;
            const label = tab.charAt(0).toUpperCase() + tab.slice(1);
            return (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
                  activeTab === tab ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
                }`}>
                {label} ({count})
              </button>
            );
          })}
        </div>
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search models..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-field pl-10"
          />
        </div>
      </div>

      {Object.values(testResults).filter(r => r.providerId === 'openrouter').map(result => (
        <div key={result.modelId} className="card p-4 text-sm break-words" role="status">
          <p className="font-semibold">{result.modelId}: {result.ok ? 'Generation verified' : 'Generation failed'}</p>
          <p>{result.responsePreview || result.error?.message}</p>
          <p>Returned model: {result.actualModelId ?? 'Not exposed'}</p>
          <p>Provider-reported response cost: {result.providerReportedCost == null ? 'Not exposed' : 'USD ' + result.providerReportedCost}</p>
          <p>NTK estimated cost: {result.estimatedCost == null ? 'Unknown' : 'USD ' + result.estimatedCost}</p>
          <p>NTK observed tokens: {result.inputTokens ?? '?'} input / {result.outputTokens ?? '?'} output / {result.totalTokens ?? '?'} total · {result.responseTimeMs}ms</p>
          {result.providerKeyData && <p>Provider-reported key tier: {result.providerKeyData.is_free_tier ? 'Free tier' : 'Paid tier'} · Provider-reported monetary usage: {result.providerKeyData.usage == null ? 'Not exposed' : 'USD ' + result.providerKeyData.usage}</p>}
          {result.providerKeyData?.free_model_daily_requests && <p>Provider-reported daily free allowance: {result.providerKeyData.free_model_daily_requests.remaining} remaining / {result.providerKeyData.free_model_daily_requests.limit} limit</p>}
          {result.diagnostics && <>
            <p>Immediate response rate window: {result.diagnostics.rateLimitHeaders['x-ratelimit-remaining'] ?? result.diagnostics.rateLimitHeaders['x-ratelimit-remaining-requests'] ?? 'Not exposed'} remaining / {result.diagnostics.rateLimitHeaders['x-ratelimit-limit'] ?? result.diagnostics.rateLimitHeaders['x-ratelimit-limit-requests'] ?? 'Not exposed'} limit</p>
            <p>Retry after: {result.diagnostics.retryAfterSeconds == null ? 'Not exposed' : result.diagnostics.retryAfterSeconds + ' seconds'} · Immediate reset: {result.diagnostics.requestResetAt ?? 'Not exposed'}</p>
          </>}
        </div>
      ))}

      {/* Desktop table */}
      <div className="hidden sm:block card overflow-x-auto">
        {modelsLoading ? (
          <div className="flex items-center justify-center py-12">
            <RefreshCw className="h-6 w-6 animate-spin text-gray-400" />
            <span className="ml-2 text-sm text-gray-500">Loading models...</span>
          </div>
        ) : displayedModels.length === 0 ? (
          <div className="py-12 text-center">
            <Box className="mx-auto h-12 w-12 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">
              {selectedKeyId ? "No models found" : "Select a provider to view models"}
            </p>
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                <th className="px-4 py-3">Model</th>
                <th className="px-4 py-3">Classification</th>
                <th className="px-4 py-3">Context</th>
                <th className="px-4 py-3">Pricing</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {displayedModels.map((model) => {
                const result = testResults[model.modelId];
                const isTesting = testingModelId === model.modelId;
                const testable = genericTestSupported(model.endpointProtocol);
                return (
                  <tr key={model.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{model.modelName || model.modelId}</p>
                        <p className="text-xs text-gray-500 truncate">
                          {model.modelId}
                          {model.endpointProtocol && (
                            <span className="ml-1 text-gray-400">· {protocolLabel(model.endpointProtocol)}</span>
                          )}
                        </p>
                      </div>
                    </td>
                    <td className="px-4 py-3">{classificationBadge(model.pricingClassification)}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{model.contextLength ? `${(model.contextLength / 1000).toFixed(0)}K` : "-"}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{pricingDisplay(model)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {testable ? (
                          <button
                            onClick={() => handleTestModel(model.modelId)}
                            disabled={isTesting}
                            className="text-primary-600 hover:text-primary-700 disabled:opacity-50"
                            title="Test Model"
                          >
                            <Play className={`h-4 w-4 ${isTesting ? "animate-spin" : ""}`} />
                          </button>
                        ) : (
                          <span
                            className="text-xs text-gray-400"
                            title={`This model uses the ${protocolLabel(model.endpointProtocol)} protocol; the generic Test Model prompt cannot represent that request, so generic testing is not currently supported.`}
                          >
                            Test unavailable
                          </span>
                        )}
                        {result && (
                          <span className={`text-xs ${result.ok ? "text-green-600" : "text-red-500"}`}>
                            {result.ok ? `${result.responseTimeMs}ms` : "Failed"}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Mobile model cards */}
      <div className="sm:hidden space-y-3">
        {modelsLoading ? (
          <div className="card flex items-center justify-center py-8">
            <RefreshCw className="h-6 w-6 animate-spin text-gray-400" />
            <span className="ml-2 text-sm text-gray-500">Loading models...</span>
          </div>
        ) : displayedModels.length === 0 ? (
          <div className="card flex flex-col items-center justify-center py-12 text-center">
            <Box className="h-12 w-12 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">
              {selectedKeyId ? "No models found" : "Select a provider to view models"}
            </p>
          </div>
        ) : (
          displayedModels.map((model) => {
            const result = testResults[model.modelId];
            const isTesting = testingModelId === model.modelId;
            const testable = genericTestSupported(model.endpointProtocol);
            return (
              <div key={model.id} className="card">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-gray-900 break-words">{model.modelName || model.modelId}</h3>
                    <p className="text-xs text-gray-500 truncate">
                      {model.modelId}
                      {model.endpointProtocol && (
                        <span className="ml-1 text-gray-400">· {protocolLabel(model.endpointProtocol)}</span>
                      )}
                    </p>
                  </div>
                  {classificationBadge(model.pricingClassification)}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {model.contextLength && (
                    <div>
                      <span className="text-gray-500">Context: </span>
                      <span className="font-medium text-gray-900">{(model.contextLength / 1000).toFixed(0)}K</span>
                    </div>
                  )}
                  <div>
                    <span className="text-gray-500">Pricing: </span>
                    <span className="font-medium text-gray-900">{pricingDisplay(model)}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Status: </span>
                    <StatusBadge status={model.available ? "operational" : "provider_down"} />
                  </div>
                  {result && (
                    <div>
                      <span className="text-gray-500">Test: </span>
                      <span className={`font-medium ${result.ok ? "text-green-600" : "text-red-500"}`}>
                        {result.ok ? `${result.responseTimeMs}ms` : result.error?.message || "Failed"}
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-3">
                  {testable ? (
                    <button
                      onClick={() => handleTestModel(model.modelId)}
                      disabled={isTesting}
                      className="btn-primary w-full text-xs py-1.5 disabled:opacity-50"
                    >
                      <Play className={`h-3 w-3 ${isTesting ? "animate-spin" : ""}`} /> {isTesting ? "Testing..." : "Test Model"}
                    </button>
                  ) : (
                    <p className="rounded-lg bg-gray-50 px-3 py-2 text-[11px] leading-snug text-gray-500">
                      Generic testing is not currently supported for the {protocolLabel(model.endpointProtocol)} protocol.
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <p className="text-xs text-center text-gray-500">
        Showing {displayedModels.length} models — {activeTab === "unknown" ? "Unknown catalog pricing" : activeTab.charAt(0).toUpperCase() + activeTab.slice(1) + " catalog pricing"}
      </p>
    </div>
  );
}
