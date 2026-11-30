import { useEffect, useRef, useState } from 'react';
import {
  getImagePreviewUrls,
  getVisibleAvatarAssets,
} from '@/lib/apiClient';
import { signedUrlRefreshDelay } from '@/lib/imageStorageConfig';
import { IdenticonAvatar } from './IdenticonAvatar';

interface Props {
  userId: string;
  seed?: string | null;
  label: string;
  size?: number;
  variant?: 'identicon' | 'initials';
  className?: string;
}

interface CachedAvatarUrl {
  url: string | null;
  expiresAt: number | null;
  failed?: boolean;
}

const EMPTY_AVATAR: CachedAvatarUrl = { url: null, expiresAt: null, failed: false };
const FAILED_AVATAR: CachedAvatarUrl = { url: null, expiresAt: null, failed: true };
const RETRY_DELAY_MS = 5000;
const MAX_RETRIES = 3;

const avatarUrlCache = new Map<string, CachedAvatarUrl>();
const avatarUrlRequests = new Map<string, Promise<CachedAvatarUrl>>();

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

function expiryOf(expiresAt: string | undefined): number | null {
  if (!expiresAt) return null;
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) ? parsed : null;
}

async function loadAvatarUrl(userId: string): Promise<CachedAvatarUrl> {
  const cached = avatarUrlCache.get(userId);
  if (cached !== undefined) return cached;

  const existing = avatarUrlRequests.get(userId);
  if (existing) return existing;

  const request = (async () => {
    try {
      const visible = await getVisibleAvatarAssets([userId]);
      const assetId = visible.data?.[0]?.assetId;
      if (!assetId) {
        avatarUrlCache.set(userId, EMPTY_AVATAR);
        return EMPTY_AVATAR;
      }
      const signed = await getImagePreviewUrls([assetId]);
      const url = signed.data?.[0]?.url;
      if (!url) return FAILED_AVATAR;
      const value: CachedAvatarUrl = {
        url,
        expiresAt: expiryOf(signed.data?.[0]?.expiresAt),
        failed: false,
      };
      avatarUrlCache.set(userId, value);
      return value;
    } catch {
      // A transient signing failure must not be cached as "no avatar".
      return FAILED_AVATAR;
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
    () => avatarUrlCache.get(userId)?.url ?? null
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let active = true;
    let retries = 0;

    function scheduleRetry() {
      if (retries >= MAX_RETRIES) return;
      retries += 1;
      timerRef.current = setTimeout(
        () => refresh(false),
        RETRY_DELAY_MS * retries
      );
    }

    function apply(value: CachedAvatarUrl) {
      if (!active) return;
      if (value.failed) {
        setUrl(null);
        scheduleRetry();
        return;
      }

      retries = 0;
      setUrl(value.url);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (value.url && value.expiresAt) {
        timerRef.current = setTimeout(
          () => refresh(true),
          Math.max(1000, signedUrlRefreshDelay(value.expiresAt))
        );
      }
    }

    function refresh(resetRetries = true) {
      if (resetRetries) retries = 0;
      if (timerRef.current) clearTimeout(timerRef.current);
      avatarUrlCache.delete(userId);
      avatarUrlRequests.delete(userId);
      void loadAvatarUrl(userId).then(apply);
    }

    function onAvatarUpdated(event: Event) {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (detail?.userId === userId) refresh(true);
    }

    const cached = avatarUrlCache.get(userId);
    if (cached) apply(cached);
    else refresh(true);

    if (typeof window !== 'undefined') {
      window.addEventListener('thread:avatar-updated', onAvatarUpdated);
    }
    return () => {
      active = false;
      if (timerRef.current) clearTimeout(timerRef.current);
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
