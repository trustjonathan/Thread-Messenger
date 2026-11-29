import { useEffect, useState } from 'react';
import { getImagePreviewUrls, markImageOpened } from '@/lib/apiClient';

interface Props {
  assetId: string;
  alt: string;
  className?: string;
  /** Only the recipient marks an opened image; the sender's own view does not. */
  markOpened?: boolean;
}

/** A chat-media attachment. Only authorized signed URLs are rendered. */
export function ChatImage({ assetId, alt, className = '', markOpened = false }: Props) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setUrl(null);

    void getImagePreviewUrls([assetId]).then((result) => {
      if (active) setUrl(result.data?.[0]?.url ?? null);
    });

    if (markOpened) {
      void markImageOpened(assetId).catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [assetId, markOpened]);

  if (!url) return null;
  return (
    <img
      src={url}
      alt={alt}
      className={`block max-h-72 w-full rounded-xl border border-thread-border object-cover ${className}`}
    />
  );
}
