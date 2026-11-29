import { useEffect, useId, useRef, useState, type FC } from 'react';
import { Check, Copy, Pencil, Trash2, X } from 'lucide-react';
import { getHumanErrorMessage } from '@/features/chat/components/ErrorMessage';

type View = 'actions' | 'editing' | 'deleting';

interface Props {
  id: string;
  isOpen: boolean;
  body: string;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (body: string) => Promise<void> | void;
  onDelete: () => Promise<void> | void;
}

const actionButtonClass =
  'thread-focus-ring flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs text-thread-text transition-colors hover:bg-thread-soft';
const quietButtonClass =
  'thread-focus-ring flex min-h-[40px] items-center gap-1 rounded-xl px-2.5 text-xs text-thread-muted transition-colors hover:bg-thread-soft';
const dangerButtonClass =
  'thread-focus-ring flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40';

/**
 * Inline actions for a message the current user sent. The row sits below the
 * bubble in normal document flow; it is intentionally not a popover so it
 * behaves the same on phones, tablets and desktop.
 */
export const MessageActions: FC<Props> = ({
  id,
  isOpen,
  body,
  canEdit,
  onClose,
  onEdit,
  onDelete,
}) => {
  const [view, setView] = useState<View>('actions');
  const [draft, setDraft] = useState(body);
  const [copied, setCopied] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const editInputId = useId();
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) return;
    setView('actions');
    setDraft(body);
    setCopied(false);
    setErrorCode(null);
  }, [isOpen, body]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const showCopied = () => {
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(body);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = body;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copiedWithFallback = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (!copiedWithFallback) throw new Error('copy failed');
      }
      showCopied();
    } catch {
      setErrorCode('OPERATION_FAILED');
    }
  };

  const handleSave = async () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed.length > 2000 || isBusy) return;
    setIsBusy(true);
    setErrorCode(null);
    try {
      await onEdit(trimmed);
      onClose();
    } catch (error) {
      setErrorCode(
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code: unknown }).code)
          : 'OPERATION_FAILED'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorCode(null);
    try {
      await onDelete();
      onClose();
    } catch (error) {
      setErrorCode(
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code: unknown }).code)
          : 'OPERATION_FAILED'
      );
    } finally {
      setIsBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id={id}
      role="group"
      aria-label="Message actions"
      data-message-actions=""
      className="mt-1.5 w-full max-w-[88%]"
    >
      {view === 'actions' ? (
        copied ? (
          <div
            role="status"
            className="flex min-h-[40px] items-center justify-end gap-1.5 px-2.5 text-xs text-thread-accent-2"
          >
            <Check className="h-3.5 w-3.5" />
            Copied
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className={actionButtonClass}
              aria-label="Copy message"
            >
              <Copy className="h-3.5 w-3.5 text-thread-accent-2" />
              Copy
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setDraft(body);
                  setErrorCode(null);
                  setView('editing');
                }}
                className={actionButtonClass}
                aria-label="Edit message"
              >
                <Pencil className="h-3.5 w-3.5 text-thread-accent-2" />
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorCode(null);
                setView('deleting');
              }}
              className={dangerButtonClass}
              aria-label="Delete message"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        )
      ) : view === 'deleting' ? (
        <div className="flex flex-wrap items-center justify-end gap-1" role="group" aria-label="Delete message">
          <span className="mr-auto px-1 text-xs text-thread-muted">Delete this message?</span>
          <button
            type="button"
            onClick={() => setView('actions')}
            className={quietButtonClass}
            aria-label="Cancel delete"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleDelete()}
            disabled={isBusy}
            className="thread-focus-ring flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-2.5 text-xs font-medium text-white disabled:opacity-50"
            aria-label="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-end gap-1.5" role="group" aria-label="Edit message">
          <label htmlFor={editInputId} className="sr-only">
            Edit message
          </label>
          <textarea
            id={editInputId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={2000}
            rows={3}
            autoFocus
            aria-label="Edit message"
            className="w-full resize-none rounded-xl border border-thread-border bg-thread-surface px-2.5 py-2 text-xs text-thread-text focus:border-thread-accent-2 focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => setView('actions')}
              className={quietButtonClass}
              aria-label="Cancel edit"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isBusy || !draft.trim() || draft.trim().length > 2000}
              className="thread-focus-ring flex min-h-[40px] items-center gap-1.5 rounded-xl bg-thread-accent px-2.5 text-xs font-medium text-white disabled:opacity-50"
              aria-label="Save edit"
            >
              <Check className="h-3.5 w-3.5" />
              Save
            </button>
          </div>
        </div>
      )}

      {errorCode && (
        <p className="mt-1 px-2.5 text-right text-[11px] text-red-600" role="alert">
          {getHumanErrorMessage(errorCode)}
        </p>
      )}
    </div>
  );
};
