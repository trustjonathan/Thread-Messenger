import { getImagePreviewUrls, getVisibleAvatarAssets } from '@/lib/apiClient';

export interface CachedAvatarUrl {
  url: string;
  expiresAt: number;
}

const urlCache = new Map<string, CachedAvatarUrl>();
const userAssetRequests = new Map<string, Promise<string | null>>();
let visibilityBatch = new Map<string, Array<(assetId: string | null) => void>>();
let visibilityBatchTimer: ReturnType<typeof setTimeout> | null = null;
let signBatch = new Map<string, Array<(url: CachedAvatarUrl | null) => void>>();
let signBatchTimer: ReturnType<typeof setTimeout> | null = null;

function flushVisibilityBatch() {
  visibilityBatchTimer = null;
  const batch = new Map(visibilityBatch);
  visibilityBatch = new Map();
  if (batch.size === 0) return;
  void getVisibleAvatarAssets([...batch.keys()]).then((result) => {
    const resolved = new Map((result.data ?? []).map((item) => [item.userId, item.assetId]));
    for (const [userId, resolvers] of batch) {
      for (const resolve of resolvers) resolve(resolved.get(userId) ?? null);
    }
  }).catch(() => {
    for (const [, resolvers] of batch) {
      for (const resolve of resolvers) resolve(null);
    }
  });
}

function resolveVisibilityInBatch(userId: string): Promise<string | null> {
  return new Promise((resolve) => {
    const resolvers = visibilityBatch.get(userId) ?? [];
    resolvers.push(resolve);
    visibilityBatch.set(userId, resolvers);
    if (!visibilityBatchTimer) visibilityBatchTimer = setTimeout(flushVisibilityBatch, 0);
  });
}

function flushSignBatch() {
  signBatchTimer = null;
  const batch = new Map(signBatch);
  signBatch = new Map();
  if (batch.size === 0) return;
  void getImagePreviewUrls([...batch.keys()]).then((result) => {
    const resolved = new Map((result.data ?? []).map((item) => [item.id, item]));
    for (const [assetId, resolvers] of batch) {
      const signed = resolved.get(assetId);
      const expiresAt = signed ? Date.parse(signed.expiresAt) : NaN;
      if (!signed?.url || !Number.isFinite(expiresAt)) {
        for (const resolve of resolvers) resolve(null);
        continue;
      }
      const value = { url: signed.url, expiresAt };
      urlCache.set(assetId, value);
      for (const resolve of resolvers) resolve(value);
    }
  }).catch(() => {
    for (const [, resolvers] of batch) {
      for (const resolve of resolvers) resolve(null);
    }
  });
}

function signInBatch(assetId: string): Promise<CachedAvatarUrl | null> {
  return new Promise((resolve) => {
    const resolvers = signBatch.get(assetId) ?? [];
    resolvers.push(resolve);
    signBatch.set(assetId, resolvers);
    if (!signBatchTimer) signBatchTimer = setTimeout(flushSignBatch, 0);
  });
}

export function getCachedAvatarUrl(assetId: string): CachedAvatarUrl | null {
  const cached = urlCache.get(assetId);
  if (!cached) return null;
  if (cached.expiresAt - 60_000 <= Date.now()) {
    urlCache.delete(assetId);
    return null;
  }
  return cached;
}

export function clearAvatarSigningCache(assetId?: string): void {
  if (assetId) urlCache.delete(assetId);
  else urlCache.clear();
}

export async function resolveVisibleAvatarAssetIds(
  userIds: string[]
): Promise<Map<string, string | null>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return new Map();

  const result = await getVisibleAvatarAssets(unique);
  const resolved = new Map<string, string | null>(unique.map((id) => [id, null]));
  for (const item of result.data ?? []) resolved.set(item.userId, item.assetId);
  return resolved;
}

export async function getStableAvatarUrls(assetIds: string[]): Promise<Map<string, CachedAvatarUrl>> {
  const unique = [...new Set(assetIds.filter(Boolean))];
  const uncached = unique.filter((assetId) => !getCachedAvatarUrl(assetId));
  await Promise.all(uncached.map(signInBatch));

  const out = new Map<string, CachedAvatarUrl>();
  for (const assetId of unique) {
    const cached = getCachedAvatarUrl(assetId);
    if (cached) out.set(assetId, cached);
  }
  return out;
}

export async function resolveAndSignAvatar(userId: string): Promise<CachedAvatarUrl | null> {
  const pending = userAssetRequests.get(userId);
  if (pending) {
    const assetId = await pending;
    if (!assetId) return null;
    return (await getStableAvatarUrls([assetId])).get(assetId) ?? null;
  }

  const request = resolveVisibilityInBatch(userId);
  userAssetRequests.set(userId, request);
  try {
    const assetId = await request;
    if (!assetId) return null;
    return (await getStableAvatarUrls([assetId])).get(assetId) ?? null;
  } finally {
    userAssetRequests.delete(userId);
  }
}
