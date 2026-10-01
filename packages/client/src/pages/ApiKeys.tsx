import ProviderOnboarding from "@/components/ProviderOnboarding";
﻿import { useEffect, useState } from "react";
import { api, type ProviderListItem } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import ProviderIcon from "@/components/ProviderIcon";
import { Plus, Search, Shield, Play, Eye, EyeOff, X, RefreshCw, Trash2 } from "lucide-react";

/**
 * The provider list comes from the server's canonical GET /api/providers
 * response (shared PROVIDER_REGISTRY) — no duplicate client-side catalog.
 * Falls back to the keys' own provider IDs while loading.
 */
function useProviderList() {
  const [providers, setProviders] = useState<ProviderListItem[]>([]);
  useEffect(() => {
    api.getProviders()
      .then((rows) => setProviders(rows.filter((p) => p.enabled)))
      .catch((e) => console.error("Failed to load providers:", e));
  }, []);
  return providers;
}

export default function ApiKeys() {
  const [keys, setKeys] = useState<Awaited<ReturnType<typeof api.getKeys>>>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterProvider, setFilterProvider] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const providers = useProviderList();
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState("");

  useEffect(() => { loadKeys(); }, []);

  async function loadKeys() {
    try {
      const data = await api.getKeys();
      setKeys(data);
    } catch (e) {
      console.error("Failed to load keys:", e);
    } finally {
      setLoading(false);
    }
  }

  async function testKey(id: string, mode: "lightweight" | "full") {
    if (busyKeyId) return;
    setBusyKeyId(id);
    setActionMessage("");
    try {
      const result = await api.testKey(id, mode);
      const providerSummary = result.providerKeyData ? ` Provider-reported key tier: ${result.providerKeyData.is_free_tier ? "Free tier" : "Paid tier"}; monetary usage: ${result.providerKeyData.usage == null ? "Not exposed" : "USD " + result.providerKeyData.usage}; free requests remaining: ${result.providerKeyData.free_model_daily_requests?.remaining ?? "Not exposed"}.` : "";
      setActionMessage(`${mode === "full" ? "Full Test" : "Lightweight Test"}: ${result.status}; ${result.models.count} models.${providerSummary}${result.chat?.response ? ` Response: ${result.chat.response.slice(0, 200)}` : ""}${result.errors.length ? ` ${result.errors.join("; ")}` : ""}`);
      await loadKeys();
    } catch {
      setActionMessage("Key test failed. Check the local server and try again.");
    } finally {
      setBusyKeyId(null);
    }
  }

  async function deleteKey(id: string) {
    if (busyKeyId || !window.confirm("Delete this locally stored key and its related local test data?")) return;
    setBusyKeyId(id);
    try {
      await api.deleteKey(id);
      setActionMessage("Local key deleted.");
      await loadKeys();
    } catch {
      setActionMessage("Local key deletion failed. Try again.");
    } finally {
      setBusyKeyId(null);
    }
  }

  function keyActions(key: (typeof keys)[number]) {
    return (
      <div className="flex flex-wrap gap-2" role="group" aria-label={`Actions for ${key.friendlyName}`}>
        <button className="btn-secondary text-xs min-h-11" disabled={!!busyKeyId} onClick={() => testKey(key.id, "lightweight")}>Lightweight Test</button>
        <button className="btn-primary text-xs min-h-11" disabled={!!busyKeyId || key.status !== "operational"} onClick={() => testKey(key.id, "full")}>Full Test</button>
        <button className="btn-secondary text-xs min-h-11" disabled={!!busyKeyId} onClick={() => deleteKey(key.id)} aria-label={`Delete ${key.friendlyName}`}><Trash2 className="h-4 w-4" /> Delete</button>
      </div>
    );
  }

  const filteredKeys = keys.filter(k => {
    if (searchQuery && !k.friendlyName?.toLowerCase().includes(searchQuery.toLowerCase()) && !k.providerId?.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (filterProvider !== "all" && k.providerId !== filterProvider) return false;
    if (filterStatus !== "all" && k.status !== filterStatus) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div>
        <span className="badge-info">API Keys</span>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Manage Your API Keys</h1>
        <p className="text-gray-600 text-sm">Add, test, and manage API keys for all your providers.</p>
      </div>

      {/* Filters - stacked on mobile */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search API keys..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-field pl-10"
          />
        </div>
        <select className="select-field w-full sm:w-auto" value={filterProvider} onChange={(e) => setFilterProvider(e.target.value)}>
          <option value="all">All Providers</option>
          {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select-field w-full sm:w-auto" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="all">All Status</option>
          <option value="operational">Operational</option>
          <option value="quota_limited">Quota Limited</option>
          <option value="invalid_key">Invalid Key</option>
          <option value="not_tested">Not Tested</option>
        </select>
        <button onClick={() => setShowAddForm(true)} className="btn-primary w-full sm:w-auto">
          <Plus className="h-4 w-4" /> Add API Key
        </button>
      </div>

      {actionMessage && <p role="status" className="text-sm text-gray-700 break-words">{actionMessage}</p>}

      {/* Desktop table - hidden on mobile */}
      <div className="hidden sm:block card overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Label</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Tested</th>
              <th className="px-4 py-3 text-center">Free</th>
              <th className="px-4 py-3 text-center">Paid</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filteredKeys.map((key) => {
              const provider = providers.find(p => p.id === key.providerId);
              return (
                <tr key={key.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ProviderIcon providerId={key.providerId} size="sm" />
                      <span className="text-sm font-medium">{provider?.name || key.providerId}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-gray-900">{key.friendlyName}</p>
                      <p className="text-xs text-gray-500">{key.maskedKey}</p>
                    </div>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={key.status} /></td>
                  <td className="px-4 py-3 text-sm text-gray-500">{key.lastTestedAt || "-"}</td>
                  <td className="px-4 py-3 text-sm text-center font-medium">{key.freeModelCount || 0}</td>
                  <td className="px-4 py-3 text-sm text-center font-medium">{key.paidModelCount || 0}</td>
                  <td className="px-4 py-3">
                    {keyActions(key)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filteredKeys.length === 0 && !loading && (
          <div className="py-12 text-center text-sm text-gray-500">No API keys found</div>
        )}
      </div>

      {/* Mobile card list - visible only on small screens */}
      <div className="sm:hidden space-y-3">
        {filteredKeys.length === 0 && !loading ? (
          <div className="card flex flex-col items-center justify-center py-12 text-center">
            <p className="text-sm text-gray-500">No API keys found</p>
          </div>
        ) : (
          filteredKeys.map((key) => {
            const provider = providers.find(p => p.id === key.providerId);
            return (
              <div key={key.id} className="card">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProviderIcon providerId={key.providerId} size="sm" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-gray-900 truncate">{key.friendlyName}</h3>
                      <p className="text-xs text-gray-500 truncate">{provider?.name || key.providerId}</p>
                    </div>
                  </div>
                  <StatusBadge status={key.status} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div>
                    <p className="font-semibold text-gray-900">{key.freeModelCount || 0}</p>
                    <p className="text-gray-500">Free</p>
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900">{key.paidModelCount || 0}</p>
                    <p className="text-gray-500">Paid</p>
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 truncate">{key.lastTestedAt || "Never"}</p>
                    <p className="text-gray-500">Last Test</p>
                  </div>
                </div>
                <div className="mt-3">{keyActions(key)}</div>
              </div>
            );
          })
        )}
      </div>

      <p className="text-xs text-center text-gray-500">
        Showing {filteredKeys.length} of {keys.length} API keys - Your API key is hidden and stored securely
      </p>

      {showAddForm && <AddKeySheet onClose={() => setShowAddForm(false)} onSaved={() => { setShowAddForm(false); loadKeys(); }} />}
    </div>
  );
}

/**
 * Providers whose endpoint is legitimately user-configured. Mirrors the
 * server's endpoint policy (packages/server/src/providers/endpoint-policy.ts);
 * the server re-validates everything — this only shapes the form.
 */
const USER_ENDPOINT_PROVIDERS = new Set(["custom-openai", "azure-openai"]);

/** Client mirror of the server's custom endpoint URL rules. */
function validateClientBaseUrl(providerId: string, url: string): string | null {
  if (!USER_ENDPOINT_PROVIDERS.has(providerId)) return null; // field not shown
  const trimmed = url.trim();
  if (!trimmed) {
    return providerId === "custom-openai" ? "A base URL is required for custom endpoints" : null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Enter a valid absolute URL including the scheme (e.g. https://)";
  }
  if (parsed.protocol === "https:") return null;
  if (parsed.protocol === "http:") {
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return null;
    return "HTTP is only allowed for localhost/127.0.0.1 development endpoints; remote endpoints must use https://";
  }
  return `URL scheme "${parsed.protocol.replace(":", "")}" is not allowed. Use https://`;
}

function AddKeySheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const providers = useProviderList();
  const [form, setForm] = useState({
    providerId: "openai",
    friendlyName: "",
    projectId: "",
    accountLabel: "",
    apiKey: "",
    baseUrl: "",
    environment: "production",
    notes: "",
    tags: [] as string[],
    testImmediately: true,
    autoRefresh: false,
  });
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const baseUrlError = validateClientBaseUrl(form.providerId, form.baseUrl);
  const showBaseUrlField = USER_ENDPOINT_PROVIDERS.has(form.providerId);

  function addTag() {
    if (tagInput.trim() && !form.tags.includes(tagInput.trim())) {
      setForm({ ...form, tags: [...form.tags, tagInput.trim()] });
      setTagInput("");
    }
  }

  async function handleSave(testFirst: boolean) {
    if (!form.apiKey.trim() || !form.friendlyName.trim()) return;
    if (baseUrlError) return;
    setSaving(true);
    try {
      const payload = { ...form };
      // Never send a baseUrl for providers whose endpoint is fixed by the server.
      if (!showBaseUrlField) payload.baseUrl = "";
      const result = await api.createKey(payload);
      if (testFirst) {
        // Post-save check is the lightweight mode: never generates tokens.
        await api.testKey(result.id, "lightweight");
      }
      onSaved();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:justify-end bg-black/50" role="dialog" aria-modal="true" aria-label="Add API Key">
      <div className="w-full sm:max-w-2xl bg-white shadow-xl flex flex-col" style={{ maxHeight: "100dvh" }}>
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4 flex-shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-gray-900">Add API Key</h2>
            <p className="text-sm text-gray-500 hidden sm:block">Connect a new API key. We'll test it and show available models.</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-gray-100 flex-shrink-0" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-4 p-4 sm:space-y-6 sm:p-6">
          <div>
            <label className="block text-sm font-medium text-gray-700">Provider</label>
            <div className="mt-1 flex items-center gap-3">
              <ProviderIcon providerId={form.providerId} size="sm" />
              <select className="select-field flex-1 min-w-0" value={form.providerId} onChange={(e) => setForm({ ...form, providerId: e.target.value })}>
                {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>

          {providers.find(p => p.id === form.providerId) && <ProviderOnboarding provider={providers.find(p => p.id === form.providerId)!} />}

          {/* Environment - wraps on very small screens */}
          <div>
            <label className="block text-sm font-medium text-gray-700">Environment</label>
            <div className="mt-1 flex flex-wrap gap-2">
              {["local", "production", "testing"].map(env => (
                <button key={env} onClick={() => setForm({ ...form, environment: env })}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium capitalize transition-colors flex-1 min-w-[80px] ${
                    form.environment === env ? "border-primary-600 bg-primary-50 text-primary-700" : "border-gray-300 text-gray-600 hover:bg-gray-50"
                  }`}>
                  {env}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">Friendly Name</label>
            <input className="input-field mt-1" placeholder="e.g. OpenAI - Main" value={form.friendlyName} onChange={(e) => setForm({ ...form, friendlyName: e.target.value })} />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">Project</label>
            <input className="input-field mt-1" placeholder="e.g. Personal, Work" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })} />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">Account Label</label>
            <input className="input-field mt-1" placeholder="e.g. Personal Account" value={form.accountLabel} onChange={(e) => setForm({ ...form, accountLabel: e.target.value })} />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">API Key</label>
            <div className="relative mt-1">
              <Shield className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input type={showKey ? "text" : "password"} className="input-field pl-10 pr-10" placeholder="sk-..." value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
              <button type="button" onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {showBaseUrlField ? (
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Base URL {form.providerId === "custom-openai" ? "(Required)" : "(Optional)"}
              </label>
              <input
                className="input-field mt-1"
                placeholder="e.g. https://api.your-endpoint.com/v1 (http:// allowed for localhost only)"
                value={form.baseUrl}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              />
              {baseUrlError ? (
                <p className="mt-1 text-xs text-red-600" role="alert">{baseUrlError}</p>
              ) : (
                <p className="mt-1 text-xs text-amber-700">
                  The API key will be sent to this endpoint for authentication and requests. Only use endpoints you trust.
                </p>
              )}
            </div>
          ) : null}

          <div>
            <label className="block text-sm font-medium text-gray-700">Notes (Optional)</label>
            <textarea className="input-field mt-1" rows={3} placeholder="e.g. Used for testing..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">Tags (Optional)</label>
            <div className="mt-1 flex items-center gap-2">
              <input className="input-field min-w-0" placeholder="Add a tag..." value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {form.tags.map(tag => (
                <span key={tag} className="badge-info flex items-center gap-1">{tag} <button onClick={() => setForm({ ...form, tags: form.tags.filter(t => t !== tag) })}>x</button></span>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
            <ToggleOption icon={<Play className="h-4 w-4" />} label="Test immediately after saving" checked={form.testImmediately} onChange={(v) => setForm({ ...form, testImmediately: v })} />
            <ToggleOption icon={<RefreshCw className="h-4 w-4" />} label="Auto-refresh status" checked={form.autoRefresh} onChange={(v) => setForm({ ...form, autoRefresh: v })} />
          </div>

          {/* Checklist - single column on very small screens */}
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
            <h4 className="text-sm font-medium text-blue-900">What will be checked</h4>
            <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-blue-800 sm:grid-cols-2">
              {["Key validity", "Available free models", "Available paid models", "Quota status", "Reset time", "Lightweight discovery (no generation)", "Errors"].map(item => (
                <div key={item} className="flex items-center gap-2"><span className="text-green-600">+</span> {item}</div>
              ))}
            </div>
          </div>
        </div>

        {/* Sticky footer - safe area aware */}
        <div className="flex flex-col gap-2 border-t border-gray-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:gap-3 sm:px-6 safe-area-bottom flex-shrink-0">
          <button onClick={onClose} className="btn-secondary w-full sm:w-auto">Cancel</button>
          <button onClick={() => handleSave(false)} disabled={saving || !!baseUrlError} className="btn-secondary w-full sm:w-auto">Save Only</button>
          <button onClick={() => handleSave(true)} disabled={saving || !!baseUrlError} className="btn-primary w-full sm:w-auto">
            <Play className="h-4 w-4" /> Save & Test
          </button>
        </div>
      </div>
    </div>
  );
}

function ToggleOption({ icon, label, checked, onChange }: { icon: React.ReactNode; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="text-primary-600 flex-shrink-0">{icon}</div>
        <p className="text-sm font-medium text-gray-900 truncate">{label}</p>
      </div>
      <button type="button" onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${checked ? "bg-primary-600" : "bg-gray-300"}`}>
        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
      </button>
    </div>
  );
}
