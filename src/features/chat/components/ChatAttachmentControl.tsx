import { useRef, useState, type ChangeEvent } from 'react';
import { Paperclip, X } from 'lucide-react';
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

  const setUploadState = (next: boolean) => {
    setUploading(next);
    onUploadingChange?.(next);
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadState(true);
    setError(null);
    const result = await uploadValidatedImage({
      file,
      kind: 'chatMedia',
      bucket: 'chat-media',
      scopeId: conversationId,
    });
    setUploadState(false);

    if (result.error || !result.data) {
      setError(result.error?.message ?? 'Could not upload the image.');
      return;
    }
    onChange(result.data);
    textareaFocusTarget?.focus();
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
