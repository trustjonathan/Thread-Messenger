import { useEffect, useState } from 'react';
import type { ApiResult, SignedImageUrl } from '../types/api';
import { signedUrlRefreshDelay } from './imageStorageConfig';

export type SignedImageFetcher = (assetIds: string[]) => Promise<ApiResult<SignedImageUrl[]>>;

const RETRY_DELAY_MS = 5000;
const MAX_RETRIES = 3;

/**
 * Keeps one signed image URL fresh. Long-lived chat, forum, and avatar views
 * cannot rely on a URL fetched once at mount because image-guard URLs expire.
 * Transient signing failures are retried with a bounded backoff instead of
 * leaving the attachment permanently blank.
 */
export function useSignedImageUrl(
  key: string | null,
  fetchUrls: SignedImageFetcher,
  refreshKey = 0
): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;

    setUrl(null);

    function scheduleRetry() {
      if (retries >= MAX_RETRIES) return;
      retries += 1;
      timer = setTimeout(() => {
        void load();
      }, RETRY_DELAY_MS * retries);
    }

    async function load() {
      if (timer) clearTimeout(timer);
      if (!key) return;

      try {
        const result = await fetchUrls([key]);
        if (!active) return;
        const signed = result.data?.[0];
        if (!signed?.url) {
          setUrl(null);
          scheduleRetry();
          return;
        }

        retries = 0;
        setUrl(signed.url);

        if (signed.expiresAt) {
          const expiresAt = Date.parse(signed.expiresAt);
          if (Number.isFinite(expiresAt)) {
            timer = setTimeout(
              () => {
                void load();
              },
              Math.max(1000, signedUrlRefreshDelay(expiresAt))
            );
          }
        }
      } catch {
        if (!active) return;
        setUrl(null);
        scheduleRetry();
      }
    }

    void load();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [key, fetchUrls, refreshKey]);

  return url;
}
