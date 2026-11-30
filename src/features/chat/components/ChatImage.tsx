import { useRef } from 'react';
import { getImagePreviewUrls, markImageOpened } from '@/lib/apiClient';
import { useSignedImageUrl } from '@/lib/useSignedImageUrl';

interface Props {
  assetId: string;
  alt: string;
  className?: string;
  /** Only the recipient marks an opened image; the sender's own view does not. */
  markOpened?: boolean;
}

/** A chat-media attachment. Only authorized signed URLs are rendered. */
export function ChatImage({ assetId, alt, className = '', markOpened = false }: Props) {
  const url = useSignedImageUrl(assetId, getImagePreviewUrls);
  const openedAssetRef = useRef<string | null>(null);

  const handleLoad = () => {
    if (!markOpened || openedAssetRef.current === assetId) return;
    openedAssetRef.current = assetId;
    void markImageOpened(assetId).catch(() => {});
  };

  if (!url) return null;
  return (
    <img
      src={url}
      alt={alt}
      onLoad={handleLoad}
      className={`block max-h-72 w-full rounded-xl border border-thread-border object-cover ${className}`}
    />
  );
}
