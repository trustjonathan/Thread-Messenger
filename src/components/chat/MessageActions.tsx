import { useEffect, useRef, useState, type CSSProperties, type FC } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, MoreVertical, Pencil, Trash2, X } from 'lucide-react';
import { getHumanErrorMessage } from '@/features/chat/components/ErrorMessage';

interface Props {
  body: string;
  canEdit: boolean;
  onEdit: (body: string) => Promise<void> | void;
  onDelete: () => Promise<void> | void;
}

export const MessageActions: FC<Props> = ({ body, canEdit, onEdit, onDelete }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [draft, setDraft] = useState(body);
  const [isBusy, setIsBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setIsOpen(false);
    setIsEditing(false);
    setIsConfirmingDelete(false);
    setErrorCode(null);
    setDraft(body);
  };

  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const right = Math.max(8, window.innerWidth - rect.right);
    // Each message wrapper owns an animation stacking context, so a dropdown
    // rendered inside it can be covered by later bubbles. Anchor the menu to
    // the viewport instead, and flip above the trigger when space is tight.
    setMenuStyle(
      window.innerHeight - rect.bottom < 260
        ? { bottom: window.innerHeight - rect.top + 4, right }
        : { top: rect.bottom + 4, right }
    );
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const handleViewportChange = () => close();
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [isOpen, body]);

  const handleSave = async () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed.length > 2000 || isBusy) return;
    setIsBusy(true);
    setErrorCode(null);
    try {
      await onEdit(trimmed);
      close();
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
      close();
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

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(body).catch(() => {});
    }
    close();
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={openMenu}
        className="thread-focus-ring flex h-7 w-7 items-center justify-center rounded-lg text-thread-muted opacity-70 transition-all hover:bg-thread-soft hover:opacity-100 focus:opacity-100"
        aria-label="Message actions"
        aria-expanded={isOpen}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {isOpen &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            className="thread-glass thread-animate-pop fixed z-[80] max-h-[70vh] w-44 overflow-y-auto rounded-2xl p-1.5"
            style={menuStyle}
            role="menu"
            aria-label="Message actions menu"
          >
          {isEditing ? (
            <div className="p-1" role="group" aria-label="Edit message">
              <label htmlFor="message-edit-input" className="sr-only">
                Edit message
              </label>
              <textarea
                id="message-edit-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={2000}
                rows={3}
                autoFocus
                aria-label="Edit message"
                className="w-full resize-none rounded-xl border border-thread-border bg-thread-surface px-2.5 py-2 text-xs text-thread-text focus:border-thread-accent-2 focus:outline-none"
              />
              <div className="mt-1.5 flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={close}
                  className="thread-focus-ring flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs text-thread-muted hover:bg-thread-soft"
                  aria-label="Cancel edit"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={isBusy || !draft.trim() || draft.trim().length > 2000}
                  className="thread-focus-ring flex min-h-[36px] items-center gap-1 rounded-lg bg-thread-accent px-2 text-xs font-medium text-white disabled:opacity-50"
                  aria-label="Save edit"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save
                </button>
              </div>
            </div>
          ) : isConfirmingDelete ? (
            <div className="p-1" role="alertdialog" aria-label="Delete message">
              <p className="px-1.5 pb-2 text-xs font-medium text-thread-text">
                Delete this message?
              </p>
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(false)}
                  className="thread-focus-ring flex min-h-[36px] items-center rounded-lg px-2 text-xs text-thread-muted hover:bg-thread-soft"
                  aria-label="Cancel delete"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={isBusy}
                  className="thread-focus-ring flex min-h-[36px] items-center gap-1 rounded-lg bg-red-600 px-2 text-xs font-medium text-white disabled:opacity-50"
                  aria-label="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs text-thread-text hover:bg-thread-soft"
                role="menuitem"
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
                    setIsEditing(true);
                  }}
                  className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs text-thread-text hover:bg-thread-soft"
                  role="menuitem"
                >
                  <Pencil className="h-3.5 w-3.5 text-thread-accent-2" />
                  Edit
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsConfirmingDelete(true)}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                role="menuitem"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </>
          )}

          {errorCode && (
            <p className="px-2.5 pb-1 text-[11px] text-red-600" role="alert">
              {getHumanErrorMessage(errorCode)}
            </p>
          )}
          </div>,
          document.body
        )}
    </div>
  );
};
