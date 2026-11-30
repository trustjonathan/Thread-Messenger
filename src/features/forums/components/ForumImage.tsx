import { useEffect, useState } from 'react';
import {
  getForumBannerImage,
  getImagePreviewUrls,
  getPublicForumBannerUrls,
} from '@/lib/apiClient';
import { useSignedImageUrl } from '@/lib/useSignedImageUrl';

interface ForumImageProps {
  assetId: string;
  alt: string;
  className?: string;
}

/** A post or comment attachment. Only authorized signed URLs are rendered. */
export function ForumImage({ assetId, alt, className = '' }: ForumImageProps) {
  const url = useSignedImageUrl(assetId, getImagePreviewUrls);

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
  const [resolvedAssetId, setResolvedAssetId] = useState<string | null>(assetId ?? null);

  useEffect(() => {
    let active = true;
    setResolvedAssetId(assetId ?? null);

    if (!assetId) {
      void getForumBannerImage(slug).then((banner) => {
        if (active) setResolvedAssetId(banner.data?.assetId ?? null);
      });
    }

    return () => {
      active = false;
    };
  }, [assetId, slug]);

  const url = useSignedImageUrl(resolvedAssetId, getPublicForumBannerUrls);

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
