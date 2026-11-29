import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, RefreshCw, Users } from 'lucide-react';
import { listForums, signInWithGoogle } from '@/lib/apiClient';
import type { CurrentUser, ForumSummary, ForumCursor, Paginated } from '@/types/api';

const FORUM_LIMIT = 20;

const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-thread-accent px-4 font-semibold text-thread-bubble-mine-text shadow-thread transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 focus-visible:ring-offset-2 focus-visible:ring-offset-thread-bg disabled:cursor-not-allowed disabled:opacity-60';
const secondaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-thread-border bg-thread-surface px-4 font-semibold text-thread-text transition hover:bg-thread-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 focus-visible:ring-offset-2 focus-visible:ring-offset-thread-bg disabled:cursor-not-allowed disabled:opacity-60';

interface ForumsPageProps {
  user: CurrentUser | null;
  authLoading: boolean;
}

function SkipLink() {
  return (
    <a
      href="#main-content"
      className="sr-only fixed left-3 top-3 z-[100] rounded-lg bg-thread-surface px-4 py-3 font-semibold text-thread-text focus:not-sr-only focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
    >
      Skip to main content
    </a>
  );
}

export default function ForumsPage({ user, authLoading }: ForumsPageProps) {
  const requestIdRef = useRef(0);
  const [forums, setForums] = useState<Paginated<ForumSummary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadForums = useCallback(async (cursor?: ForumCursor) => {
    const requestId = ++requestIdRef.current;
    setBusy(true);
    setError(null);

    const res = await listForums({ cursor, limit: FORUM_LIMIT });
    if (requestId !== requestIdRef.current) return;

    if (!res.data || res.error) {
      setError('Forums could not be loaded. Try again.');
    } else if (cursor) {
      setForums((current) =>
        current
          ? {
              items: [...current.items, ...res.data!.items],
              nextCursor: res.data!.nextCursor,
              hasMore: res.data!.hasMore,
            }
          : res.data
      );
    } else {
      setForums(res.data);
    }
    setLoading(false);
    setBusy(false);
  }, []);

  useEffect(() => {
    if (authLoading || !user?.usernameSet) {
      setLoading(false);
      return;
    }
    void loadForums();
    return () => {
      requestIdRef.current += 1;
    };
  }, [authLoading, user?.usernameSet, loadForums]);

  const handleSignIn = async () => {
    setBusy(true);
    try {
      await signInWithGoogle();
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) {
    return (
      <>
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-screen items-center justify-center overflow-x-hidden bg-thread-bg px-4 text-thread-text"
        >
          <RefreshCw className="h-6 w-6 animate-spin text-thread-accent" aria-hidden="true" />
        </main>
      </>
    );
  }

  if (!user?.usernameSet) {
    return (
      <>
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-screen items-center justify-center overflow-x-hidden bg-thread-bg px-4 py-10 text-thread-text"
        >
          <div className="thread-card w-full max-w-md animate-thread-in space-y-5 p-6 text-center sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight">Browse forums</h1>
          <p className="text-sm leading-6 text-thread-muted">
            Sign in with Google to see the forums you can join.
          </p>
          {user && !user.usernameSet ? (
            <Link to="/choose-username" className={`${primaryButton} w-full`}>
              Choose a username
            </Link>
          ) : (
            <button type="button" onClick={handleSignIn} disabled={busy} className={`${primaryButton} w-full`}>
              {busy ? 'Signing in…' : 'Sign in with Google'}
            </button>
          )}
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <SkipLink />
      <main
        id="main-content"
        tabIndex={-1}
        className="min-h-screen overflow-x-hidden bg-thread-bg px-4 py-6 text-thread-text sm:py-10"
      >
        <div className="mx-auto w-full max-w-5xl space-y-6 animate-thread-in">
        <Link
          to="/chats"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to chats
        </Link>

        <header className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Browse forums</h1>
          <p className="text-sm leading-6 text-thread-muted">
            Find a space, join it, and share what you are working on.
          </p>
        </header>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-thread-border bg-thread-surface px-3 py-2 text-sm">
            <AlertCircle className="h-4 w-4 shrink-0 text-thread-muted" aria-hidden="true" />
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <RefreshCw className="h-6 w-6 animate-spin text-thread-accent" aria-hidden="true" />
          </div>
        ) : (
          <section aria-label="Available forums" className="grid gap-4 sm:grid-cols-2">
            {forums?.items.map((forum) => (
              <Link
                key={forum.id}
                to={`/f/${forum.slug}`}
                className="thread-card group flex min-h-40 flex-col justify-between gap-4 p-5 transition hover:shadow-thread-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 focus-visible:ring-offset-2 focus-visible:ring-offset-thread-bg"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-lg font-bold">{forum.name}</h2>
                    <ArrowRight className="h-5 w-5 shrink-0 text-thread-muted transition group-hover:translate-x-1" aria-hidden="true" />
                  </div>
                  <p className="text-sm leading-6 text-thread-muted">{forum.description}</p>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs text-thread-muted">
                  <span className="font-mono">/{forum.slug}</span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-4 w-4" aria-hidden="true" />
                    {forum.memberCount} {forum.memberCount === 1 ? 'member' : 'members'}
                  </span>
                </div>
              </Link>
            ))}
          </section>
        )}

        {forums?.hasMore && (
          <button
            type="button"
            onClick={() => void loadForums(forums.nextCursor ?? undefined)}
            disabled={busy}
            className={`${secondaryButton} w-full`}
          >
            {busy ? 'Loading…' : 'More forums'}
          </button>
        )}
        </div>
      </main>
    </>
  );
}
