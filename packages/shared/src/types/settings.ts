export interface AppSettings {
  id: string;
  healthCheckEnabled: boolean;
  healthCheckIntervalMinutes: number;
  defaultTimeoutMs: number;
  maxConcurrentTests: number;
  theme: 'light' | 'dark' | 'system';
  demoMode: boolean;
}
