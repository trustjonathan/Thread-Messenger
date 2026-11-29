import { useEffect, useState } from 'react';
import {
  getForumBannerImage,
  getImagePreviewUrls,
  getPublicForumBannerUrls,
} from '@/lib/apiClient';

interface ForumImageProps {
  assetId: string;
  alt: string;
  className?: string;
}

/** A post or comment attachment. Only authorized signed URLs are rendered. */
export function ForumImage({ assetId, alt, className = '' }: ForumImageProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setUrl(null);
    void getImagePreviewUrls([assetId]).then((result) => {
      if (active) setUrl(result.data?.[0]?.url ?? null);
    });
    return () => {
      active = false;
    };
  }, [assetId]);

  if (!url) return null;
  return (
    <img
      src={url}
      alt={alt}
      className={`block max-h-80 w-full rounded-xl border border-thread-border object-cover ${className}`}
    />
  );
}

interface ForumBannerImageProps {
  /** Signed-in forums already know the asset id; signed-out pages use slug. */
  assetId?: string | null;
  slug: string;
}

/** The active public banner. Falls back to the caller's gradient placeholder. */
export function ForumBannerImage({ assetId, slug }: ForumBannerImageProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setUrl(null);

    const load = async () => {
      let id = assetId;
      if (!id) {
        const banner = await getForumBannerImage(slug);
        id = banner.data?.assetId ?? null;
      }
      if (!id) return;
      const result = await getPublicForumBannerUrls([id]);
      if (active) setUrl(result.data?.[0]?.url ?? null);
    };

    void load();
    return () => {
      active = false;
    };
  }, [assetId, slug]);

  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      aria-hidden="true"
      className="absolute inset-0 h-full w-full object-cover"
    />
  );
}
