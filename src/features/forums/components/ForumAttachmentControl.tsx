import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { LoaderCircle, RefreshCw, X } from 'lucide-react';
import { uploadValidatedImage } from '@/lib/imageUpload';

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
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<'idle' | 'compressing' | 'uploading' | 'failed'>('idle');
  const [progress, setProgress] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPickedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError(null);
  };

  const uploadPickedFile = async () => {
    if (!pickedFile) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('compressing');
    setProgress(10);
    setUploading(true);
    setError(null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    setPhase('uploading');
    setProgress(35);
    const result = await uploadValidatedImage({
      file: pickedFile,
      kind: 'forumImage',
      bucket: 'forum-images',
      scopeId: forumId,
      signal: controller.signal,
    });
    setUploading(false);
    abortRef.current = null;

    if (result.error || !result.data) {
      setPhase('failed');
      setProgress(0);
      setError(result.error?.message ?? 'Could not upload the image.');
      return;
    }
    setProgress(100);
    setPhase('idle');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPickedFile(null);
    onChange(result.data);
  };

  const cancelUpload = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setUploading(false);
    setPhase('idle');
    setProgress(0);
    setError('Upload cancelled.');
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
        <div
          role="group"
          aria-label="Selected forum image"
          className="rounded-xl border border-thread-border bg-thread-surface p-2"
        >
          <p className="text-xs text-thread-muted">Image ready to attach</p>
        </div>
      )}
      {previewUrl && !assetId && (
        <div role="dialog" aria-label="Forum image preview" className="space-y-3 rounded-2xl border border-thread-border bg-thread-surface p-3">
          <img src={previewUrl} alt="Selected forum image preview" className="max-h-64 w-full rounded-xl object-cover" />
          <div className="h-1.5 overflow-hidden rounded-full bg-thread-soft" aria-label="Upload progress">
            <div
              className="h-full rounded-full bg-thread-accent"
              style={{ width: `${progress}%` }}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            />
          </div>
          <div className="flex items-center gap-2">
            {uploading ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span className="flex-1 text-xs text-thread-muted">
                  {phase === 'compressing' ? 'Compressing…' : 'Uploading…'}
                </span>
                <button type="button" onClick={cancelUpload} className="min-h-11 px-3 text-xs">Cancel</button>
              </>
            ) : (
              <>
                {phase === 'failed' ? (
                  <button type="button" onClick={uploadPickedFile} className="min-h-11 flex-1 rounded-xl border border-thread-border">
                    <RefreshCw className="mr-1 inline h-4 w-4" aria-hidden="true" />
                    Retry
                  </button>
                ) : (
                  <button type="button" onClick={uploadPickedFile} className="min-h-11 flex-1 rounded-xl bg-thread-text px-3 text-thread-bg">
                    Attach image
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                    setPickedFile(null);
                    setError(null);
                    setPhase('idle');
                  }}
                  className="min-h-11 px-3"
                  aria-label="Cancel image preview"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
