import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { ChatImage } from './ChatImage';

interface Props {
  assetId: string;
  open: boolean;
  onClose: () => void;
  markOpened?: boolean;
}

export function ChatImageViewer({ assetId, open, onClose, markOpened = false }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close photo viewer"
        className="thread-focus-ring absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <ChatImage
        assetId={assetId}
        alt="Full-screen chat photo"
        markOpened={markOpened}
        className="max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] object-contain border-0"
      />
    </div>
  );
}
