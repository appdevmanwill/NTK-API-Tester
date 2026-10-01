import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Settings as SettingsIcon, Shield, Clock, Palette, ToggleLeft, ToggleRight, Save, Sun, Moon, Monitor } from "lucide-react";

export default function Settings() {
  const [settings, setSettings] = useState<any>({
    healthCheckEnabled: true, healthCheckInterval: 300, testTimeout: 30000,
    autoRefreshModels: false, saveEncrypted: true, theme: "light",
    demoMode: false, notificationEmail: "",
  });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api.getSettings().then(d => setSettings((p: any) => ({ ...p, ...d }))).catch(() => {});
  }, []);
  async function handleSave() {
    setSaving(true);
    try { await api.updateSettings(settings); alert("Settings saved"); }
    catch (e: any) { alert(e.message); } finally { setSaving(false); }
  }
  const themes = [
    { key: "light", label: "Light", Icon: Sun },
    { key: "dark", label: "Dark", Icon: Moon },
    { key: "system", label: "System", Icon: Monitor },
  ];
  function tc(key: string) {
    return settings.theme === key
      ? "border-primary-600 bg-primary-50 text-primary-700"
      : "border-gray-300 text-gray-600 hover:bg-gray-50";
  }
  return (
    <div className="space-y-6">
      <div>
        <span className="badge-info">Settings</span>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Settings</h1>
        <p className="text-gray-600 text-sm">Configure your API tester preferences.</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="card">
            <div className="flex items-center gap-3 mb-4"><Shield className="h-5 w-5 text-primary-600" /><h2 className="text-lg font-semibold text-gray-900">Health Check</h2></div>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-gray-900">Enable Health Checks</p><p className="text-xs text-gray-500">Periodically test API keys</p></div>
                <button onClick={() => setSettings({ ...settings, healthCheckEnabled: !settings.healthCheckEnabled })} className="text-primary-600 flex-shrink-0">
                  {settings.healthCheckEnabled ? <ToggleRight className="h-8 w-8" /> : <ToggleLeft className="h-8 w-8 text-gray-400" />}
                </button>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Check Interval</label>
                <select className="select-field mt-1" value={settings.healthCheckInterval} onChange={(e) => setSettings({ ...settings, healthCheckInterval: Number(e.target.value) })}>
                  <option value={60}>Every minute</option><option value={300}>Every 5 minutes</option><option value={900}>Every 15 minutes</option><option value={3600}>Every hour</option>
                </select>
              </div>
            </div>
          </div>
          <div className="card">
            <div className="flex items-center gap-3 mb-4"><Clock className="h-5 w-5 text-primary-600" /><h2 className="text-lg font-semibold text-gray-900">Timeout</h2></div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Request Timeout (ms)</label>
              <select className="select-field mt-1" value={settings.testTimeout} onChange={(e) => setSettings({ ...settings, testTimeout: Number(e.target.value) })}>
                <option value={10000}>10 seconds</option><option value={30000}>30 seconds</option><option value={60000}>60 seconds</option><option value={120000}>2 minutes</option>
              </select>
            </div>
          </div>
          <div className="card">
            <div className="flex items-center gap-3 mb-4"><Palette className="h-5 w-5 text-primary-600" /><h2 className="text-lg font-semibold text-gray-900">Appearance</h2></div>
            <div className="flex flex-wrap gap-3">
              {themes.map(({ key, label, Icon }) => (
                <button key={key} onClick={() => setSettings({ ...settings, theme: key })}
                  className={"flex-1 min-w-[80px] flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-sm font-medium transition-colors " + tc(key)}>
                  <Icon className="h-4 w-4" /><span>{label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="flex items-center gap-3 mb-4"><SettingsIcon className="h-5 w-5 text-primary-600" /><h2 className="text-lg font-semibold text-gray-900">General</h2></div>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-gray-900">Auto-refresh Models</p><p className="text-xs text-gray-500">Refresh model lists after testing</p></div>
                <button onClick={() => setSettings({ ...settings, autoRefreshModels: !settings.autoRefreshModels })} className="text-primary-600 flex-shrink-0">{settings.autoRefreshModels ? <ToggleRight className="h-8 w-8" /> : <ToggleLeft className="h-8 w-8 text-gray-400" />}</button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-gray-900">Demo Mode</p><p className="text-xs text-gray-500">Show sample data instead of real responses</p></div>
                <button onClick={() => setSettings({ ...settings, demoMode: !settings.demoMode })} className="text-primary-600 flex-shrink-0">{settings.demoMode ? <ToggleRight className="h-8 w-8" /> : <ToggleLeft className="h-8 w-8 text-gray-400" />}</button>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Notification Email</label>
                <input className="input-field mt-1" type="email" placeholder="you@example.com" value={settings.notificationEmail || ""} onChange={(e) => setSettings({ ...settings, notificationEmail: e.target.value })} />
              </div>
            </div>
          </div>
        </div>
        <div className="space-y-4">
          <div className="card"><h3 className="mb-3 font-semibold text-gray-900">About</h3>
            <div className="space-y-2 text-sm text-gray-600"><p><span className="font-medium text-gray-900">Version:</span> 1.0.0</p><p><span className="font-medium text-gray-900">Build:</span> 2026-09-20</p></div>
          </div>
        </div>
      </div>
      <div className="flex justify-end">
        <button onClick={handleSave} disabled={saving} className="btn-primary"><Save className="h-4 w-4" /> {saving ? "Saving..." : "Save Settings"}</button>
      </div>
    </div>
  );
}
