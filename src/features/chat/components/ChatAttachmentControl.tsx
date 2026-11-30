import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Paperclip, X, RefreshCw, LoaderCircle } from 'lucide-react';
import { uploadValidatedImage } from '@/lib/imageUpload';
import { ChatImage } from './ChatImage';

interface Props {
  conversationId: string;
  assetId: string | null;
  onChange: (assetId: string | null) => void;
  disabled?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
}

/** Uploads one chat-scoped image and keeps its asset id in the composer draft. */
export function ChatAttachmentControl({
  conversationId,
  assetId,
  onChange,
  disabled = false,
  onUploadingChange,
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

  useEffect(() => {
    const keepUploadAlive = () => {
      // Intentionally no cancellation on pagehide/visibilitychange:
      // an in-flight upload remains resumable and can be retried locally.
    };
    document.addEventListener('visibilitychange', keepUploadAlive);
    window.addEventListener('pagehide', keepUploadAlive);
    return () => {
      document.removeEventListener('visibilitychange', keepUploadAlive);
      window.removeEventListener('pagehide', keepUploadAlive);
    };
  }, []);

  const setUploadState = (next: boolean) => {
    setUploading(next);
    onUploadingChange?.(next);
  };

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
    setUploadState(true);
    setError(null);
    const result = await (async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      setPhase('uploading');
      setProgress(35);
      return uploadValidatedImage({
        file: pickedFile,
        kind: 'chatMedia',
        bucket: 'chat-media',
        scopeId: conversationId,
        signal: controller.signal,
      });
    })();
    setUploadState(false);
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
    textareaFocusTarget?.focus();
  };

  const cancelUpload = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setUploadState(false);
    setPhase('idle');
    setProgress(0);
    setError('Upload cancelled.');
  };

  // The composer textarea stays the natural focus target after choosing a file.
  const textareaFocusTarget =
    typeof document === 'undefined'
      ? null
      : document.querySelector<HTMLTextAreaElement>('#composer-message-input');

  return (
    <div className="relative flex shrink-0 items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFile}
        className="hidden"
        aria-label="Chat image upload"
        disabled={disabled || uploading}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || uploading}
        aria-label="Attach image"
        title={uploading ? 'Uploading image…' : 'Attach image'}
        className="thread-focus-ring flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-full border border-thread-border text-thread-muted transition hover:bg-thread-soft focus:ring-2 focus:ring-thread-accent-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Paperclip className="h-4 w-4" aria-hidden="true" />
      </button>

      {assetId && (
        <div
          role="group"
          aria-label="Attached image"
          className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-thread-border"
        >
          <ChatImage
            assetId={assetId}
            alt="Selected chat image"
            className="h-full w-full rounded-none border-0 object-cover"
          />
          <button
            type="button"
            onClick={() => onChange(null)}
            disabled={disabled || uploading}
            aria-label="Remove attached image"
            title="Remove attached image"
            className="thread-focus-ring absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-bl-lg bg-thread-surface text-thread-text focus:ring-1 focus:ring-thread-accent-2 disabled:opacity-60"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {previewUrl && !assetId && (
        <div
          role="dialog"
          aria-label="Photo preview"
          className="fixed inset-x-3 bottom-24 z-50 mx-auto max-w-sm rounded-2xl border border-thread-border bg-thread-surface p-3 shadow-xl"
        >
          <img
            src={previewUrl}
            alt="Selected chat image preview"
            className="h-48 w-full rounded-xl object-cover"
          />
          <div className="mt-3">
            <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-thread-soft" aria-label="Upload progress">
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
                  <button type="button" onClick={cancelUpload} className="min-h-[44px] px-3 text-xs">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  {phase === 'failed' ? (
                    <button
                      type="button"
                      onClick={uploadPickedFile}
                      className="min-h-[44px] flex-1 rounded-xl border border-thread-border"
                    >
                      <RefreshCw className="mr-1 inline h-4 w-4" aria-hidden="true" />
                      Retry
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={uploadPickedFile}
                      className="min-h-[44px] flex-1 rounded-xl bg-thread-text px-3 text-thread-bg"
                    >
                      Send photo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(previewUrl);
                      setPreviewUrl(null);
                      setPickedFile(null);
                      setError(null);
                      setPhase('idle');
                    }}
                    className="min-h-[44px] px-3"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="absolute bottom-full left-0 z-10 mb-2 whitespace-nowrap rounded-lg border border-thread-border bg-thread-surface px-2 py-1 text-xs text-thread-text"
        >
          {error}
        </p>
      )}
    </div>
  );
}
