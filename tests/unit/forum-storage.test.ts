import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPendingForumSlug,
  getPendingForumSlug,
  setPendingForumSlug,
} from '@/lib/forumStorage';

const PENDING_FORUM_KEY = 'thread_pending_forum';
const DAY_MS = 24 * 60 * 60 * 1000;

function createLocalStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe('forum slug handoff storage', () => {
  let store: Storage;

  beforeEach(() => {
    store = createLocalStorage();
    vi.stubGlobal('window', { localStorage: store });
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stores, reads, and clears the pending forum slug with one key', () => {
    setPendingForumSlug('kabale-university');

    expect(store.length).toBe(1);
    expect(store.key(0)).toBe(PENDING_FORUM_KEY);
    expect(store.getItem(PENDING_FORUM_KEY)).toBe(
      JSON.stringify({ slug: 'kabale-university', savedAt: 1_700_000_000_000 })
    );
    expect(getPendingForumSlug()).toBe('kabale-university');

    clearPendingForumSlug();
    expect(store.getItem(PENDING_FORUM_KEY)).toBeNull();
    expect(getPendingForumSlug()).toBeNull();
  });

  it('deletes an expired handoff and does not return the slug', () => {
    store.setItem(
      PENDING_FORUM_KEY,
      JSON.stringify({ slug: 'development', savedAt: Date.now() - DAY_MS - 1 })
    );

    expect(getPendingForumSlug()).toBeNull();
    expect(store.getItem(PENDING_FORUM_KEY)).toBeNull();
  });

  it('deletes malformed handoff data', () => {
    store.setItem(PENDING_FORUM_KEY, '{not-json');

    expect(getPendingForumSlug()).toBeNull();
    expect(store.getItem(PENDING_FORUM_KEY)).toBeNull();
  });
});
