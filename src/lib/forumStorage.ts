/**
 * One-key handoff for the forum a visitor intended to open before Google OAuth.
 * The value is not a secret and expires after 24 hours.
 */

const PENDING_FORUM_KEY = 'thread_pending_forum';
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

interface PendingForum {
  slug: string;
  savedAt: number;
}

function storage(): Storage | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage;
}

function isPendingForum(value: unknown): value is PendingForum {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<PendingForum>;
  return typeof record.slug === 'string' && typeof record.savedAt === 'number';
}

export function setPendingForumSlug(slug: string): void {
  const store = storage();
  const clean = slug.trim();
  if (!store || !clean) return;

  try {
    store.setItem(PENDING_FORUM_KEY, JSON.stringify({ slug: clean, savedAt: Date.now() }));
  } catch {
    // Ignore storage failures in private browsing.
  }
}

export function getPendingForumSlug(): string | null {
  const store = storage();
  if (!store) return null;

  try {
    const raw = store.getItem(PENDING_FORUM_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!isPendingForum(parsed)) {
      clearPendingForumSlug();
      return null;
    }

    if (Date.now() - parsed.savedAt > TWENTY_FOUR_HOURS_MS) {
      clearPendingForumSlug();
      return null;
    }

    return parsed.slug;
  } catch {
    clearPendingForumSlug();
    return null;
  }
}

export function clearPendingForumSlug(): void {
  const store = storage();
  if (!store) return;

  try {
    store.removeItem(PENDING_FORUM_KEY);
  } catch {
    // Ignore storage failures in private browsing.
  }
}
