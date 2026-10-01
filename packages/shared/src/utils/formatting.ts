export function formatTokens(n: number | null): string {
  if (n === null || n === undefined) return '0';
  if (n >= 1_000_000) {
    const val = n / 1_000_000;
    return val % 1 === 0 ? `${val}M` : `${val.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    return n.toLocaleString('en-US');
  }
  return n.toString();
}

export function formatCost(n: number | null): string {
  if (n === null || n === undefined || n === 0) return 'Unknown';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export function formatDuration(ms: number | null): string {
  if (ms === null || ms === undefined) return 'N/A';
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  return sec < 10 ? `${sec.toFixed(1)}s` : `${Math.round(sec)}s`;
}

export function formatQuotaReset(resetAt: string | null): { text: string; isLive: boolean } {
  if (!resetAt) return { text: 'Reset time not supplied by provider', isLive: false };
  const resetDate = new Date(resetAt);
  const now = new Date();
  const diffMs = resetDate.getTime() - now.getTime();
  if (diffMs <= 0) return { text: 'Reset pending', isLive: true };
  const diffMin = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours > 0) return { text: `Resets in ${hours}h ${mins}m`, isLive: true };
  return { text: `Resets in ${mins}m`, isLive: true };
}

export function formatModelCapabilities(model: any): string[] {
  const caps: string[] = [];
  if (model.supportsText) caps.push('Text');
  if (model.supportsVision) caps.push('Vision');
  if (model.supportsAudio) caps.push('Audio');
  if (model.supportsTools) caps.push('Tools');
  if (model.supportsEmbeddings) caps.push('Embeddings');
  if (model.supportsImageGeneration) caps.push('Images');
  if (model.supportsStructuredOutput) caps.push('Structured Output');
  if (model.isFree) caps.push('Free');
  return caps;
}
