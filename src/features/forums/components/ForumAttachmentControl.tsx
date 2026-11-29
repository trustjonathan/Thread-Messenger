import { useRef, useState, type ChangeEvent } from 'react';
import { uploadValidatedImage } from '@/lib/imageUpload';
import { ForumImage } from './ForumImage';

interface Props {
  forumId: string;
  assetId: string | null;
  onChange: (assetId: string | null) => void;
  disabled?: boolean;
  label?: string;
}

/** Uploads one forum-scoped image and keeps the asset id in the caller's draft. */
export function ForumAttachmentControl({
  forumId,
  assetId,
  onChange,
  disabled = false,
  label = 'Attach image',
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploading(true);
    setError(null);
    const result = await uploadValidatedImage({
      file,
      kind: 'forumImage',
      bucket: 'forum-images',
      scopeId: forumId,
    });
    setUploading(false);

    if (result.error || !result.data) {
      setError(result.error?.message ?? 'Could not upload the image.');
      return;
    }
    onChange(result.data);
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFile}
        className="hidden"
        aria-label={label}
        disabled={disabled || uploading}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || uploading}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-thread-border bg-thread-surface px-3 text-xs font-semibold text-thread-text transition hover:bg-thread-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {uploading ? 'Uploading…' : assetId ? 'Change image' : label}
        </button>
        {assetId && (
          <button
            type="button"
            onClick={() => onChange(null)}
            disabled={disabled || uploading}
            className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 disabled:opacity-60"
          >
            Remove image
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-thread-text">
          {error}
        </p>
      )}
      {assetId && (
        <ForumImage assetId={assetId} alt="Selected image preview" className="max-h-48" />
      )}
    </div>
  );
}
