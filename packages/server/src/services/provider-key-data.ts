import { v4 as uuidv4 } from 'uuid';
import { db, providerKeyData } from '@ntk/db';
import { normalizeOpenRouterKeyData } from '@ntk/shared';

/** Append sanitized provider snapshots independently of observed generations. */
export function persistProviderKeyData(apiKeyId: string, providerId: string, raw: unknown) {
  const data = providerId === 'openrouter' ? normalizeOpenRouterKeyData(raw) : null;
  if (!data) return null;
  db.insert(providerKeyData).values({ id: uuidv4(), apiKeyId, providerId,
    dataJson: JSON.stringify(data), fetchedAt: new Date().toISOString() }).run();
  return data;
}
