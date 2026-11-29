import { useEffect, useState } from 'react';
import {
  getImagePreviewUrls,
  getVisibleAvatarAssets,
} from '@/lib/apiClient';
import { IdenticonAvatar } from './IdenticonAvatar';

interface Props {
  userId: string;
  seed?: string | null;
  label: string;
  size?: number;
  variant?: 'identicon' | 'initials';
  className?: string;
}

const avatarUrlCache = new Map<string, string | null>();
const avatarUrlRequests = new Map<string, Promise<string | null>>();

/** Call after replacing an avatar so mounted avatars refetch the new asset. */
export function clearAvatarCache(userId: string): void {
  avatarUrlCache.delete(userId);
  avatarUrlRequests.delete(userId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('thread:avatar-updated', { detail: { userId } })
    );
  }
}

async function loadAvatarUrl(userId: string): Promise<string | null> {
  const cached = avatarUrlCache.get(userId);
  if (cached !== undefined) return cached;

  const existing = avatarUrlRequests.get(userId);
  if (existing) return existing;

  const request = (async () => {
    try {
      const visible = await getVisibleAvatarAssets([userId]);
      const assetId = visible.data?.[0]?.assetId;
      if (!assetId) {
        avatarUrlCache.set(userId, null);
        return null;
      }
      const signed = await getImagePreviewUrls([assetId]);
      const url = signed.data?.[0]?.url ?? null;
      avatarUrlCache.set(userId, url);
      return url;
    } catch {
      avatarUrlCache.set(userId, null);
      return null;
    }
  })().finally(() => {
    avatarUrlRequests.delete(userId);
  });

  avatarUrlRequests.set(userId, request);
  return request;
}

/** Uploaded avatar when available, with the existing identicon as fallback. */
export function UserAvatar({
  userId,
  seed,
  label,
  size = 40,
  variant = 'identicon',
  className = '',
}: Props) {
  const [url, setUrl] = useState<string | null>(
    () => avatarUrlCache.get(userId) ?? null
  );

  useEffect(() => {
    let active = true;

    const refresh = () => {
      avatarUrlCache.delete(userId);
      avatarUrlRequests.delete(userId);
      void loadAvatarUrl(userId).then((next) => {
        if (active) setUrl(next);
      });
    };

    const onAvatarUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (detail?.userId === userId) refresh();
    };

    const cached = avatarUrlCache.get(userId);
    if (cached !== undefined) setUrl(cached);
    else refresh();

    if (typeof window !== 'undefined') {
      window.addEventListener('thread:avatar-updated', onAvatarUpdated);
    }
    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('thread:avatar-updated', onAvatarUpdated);
      }
    };
  }, [userId]);

  if (url) {
    return (
      <img
        src={url}
        alt=""
        role="img"
        aria-label={`${label} avatar`}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 rounded-full border border-black/10 object-cover select-none dark:border-white/10 ${className}`}
      />
    );
  }

  return (
    <IdenticonAvatar
      userId={userId}
      seed={seed ?? ''}
      label={label}
      size={size}
      variant={variant}
      className={className}
    />
  );
}
