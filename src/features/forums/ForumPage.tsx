import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Image as ImageIcon,
  LogIn,
  LogOut,
  MessageCircle,
  MoreVertical,
  RefreshCw,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import {
  clearPendingForumSlug,
  setPendingForumSlug,
} from '@/lib/forumStorage';
import { copyTextToClipboard } from '@/lib/clipboard';
import {
  createComment,
  createPost,
  deleteComment,
  deletePost,
  getForum,
  getForumPreview,
  joinForum,
  leaveForum,
  listComments,
  listPosts,
  reportForumContent,
  setForumBanner,
  signInWithGoogle,
} from '@/lib/apiClient';
import { uploadValidatedImage } from '@/lib/imageUpload';
import type { ApiError, CurrentUser, ForumComment, ForumCursor, ForumPost, ForumPreview, ForumSummary, Paginated } from '@/types/api';
import { ForumAttachmentControl } from './components/ForumAttachmentControl';
import { ForumAuthor } from './components/ForumAuthor';
import { ForumBannerImage, ForumImage } from './components/ForumImage';
import { ForumMobileTabs, type ForumMobileView } from './components/ForumMobileTabs';

const POST_LIMIT = 10;
const COMMENT_LIMIT = 10;
const TITLE_LIMIT = 120;
const POST_LIMIT_BYTES = 2000;
const COMMENT_LIMIT_BYTES = 1000;

const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-thread-accent px-4 font-semibold text-thread-bubble-mine-text shadow-thread transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 focus-visible:ring-offset-2 focus-visible:ring-offset-thread-bg disabled:cursor-not-allowed disabled:opacity-60';
const secondaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-thread-border bg-thread-surface px-4 font-semibold text-thread-text transition hover:bg-thread-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 focus-visible:ring-offset-2 focus-visible:ring-offset-thread-bg disabled:cursor-not-allowed disabled:opacity-60';
const fieldClass =
  'w-full rounded-xl border border-thread-border bg-thread-surface px-3 py-2.5 text-sm text-thread-text placeholder:text-thread-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 disabled:opacity-60';
const menuItemClass =
  'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-thread-text transition hover:bg-thread-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent';

interface ForumPageProps {
  user: CurrentUser | null;
  authLoading: boolean;
}

interface CommentThread {
  items: ForumComment[];
  nextCursor: ForumCursor | null;
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
  error: string | null;
}

const EMPTY_COMMENT_THREAD: CommentThread = {
  items: [],
  nextCursor: null,
  hasMore: false,
  loading: false,
  loaded: false,
  error: null,
};

interface ReportTarget {
  kind: 'post' | 'comment';
  targetId: string;
  forumId: string;
}

interface DeleteTarget {
  kind: 'post' | 'comment';
  id: string;
}

function actionErrorMessage(error: ApiError | null): string {
  switch (error?.code) {
    case 'RATE_LIMITED':
      return 'Too many requests. Try again in a moment.';
    case 'VALIDATION_ERROR':
      return 'Check your input and try again.';
    case 'NETWORK_ERROR':
      return 'Connection lost. Try again.';
    default:
      return 'That action could not be completed.';
  }
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const BANNER_GRADIENTS = [
  'linear-gradient(120deg, var(--thread-accent), var(--thread-accent-2))',
  'linear-gradient(120deg, var(--thread-accent-2), var(--thread-accent-3))',
  'linear-gradient(120deg, var(--thread-accent-3), var(--thread-accent-2))',
  'linear-gradient(120deg, var(--thread-accent-2), var(--thread-accent))',
];

function bannerGradient(slug: string): string {
  let hash = 0;
  for (let index = 0; index < slug.length; index += 1) {
    hash = (hash * 31 + slug.charCodeAt(index)) >>> 0;
  }
  return BANNER_GRADIENTS[hash % BANNER_GRADIENTS.length];
}

function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const update = () => {
      setKeyboardOpen(window.innerHeight - viewport.height > 120);
    };
    viewport.addEventListener('resize', update);
    window.addEventListener('resize', update);
    update();
    return () => {
      viewport.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return keyboardOpen;
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const query = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);

  return isDesktop;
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

function ForumUnavailable() {
  return (
    <>
      <SkipLink />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-screen items-center justify-center overflow-x-hidden bg-thread-bg px-4 py-10 text-thread-text"
      >
        <div className="thread-card w-full max-w-md animate-thread-in p-6 text-center sm:p-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-thread-soft text-thread-muted">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-balance text-xl font-bold">Forum unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-thread-muted">
            This forum cannot be shown right now.
          </p>
          <Link to="/forums" className={`${primaryButton} mt-6 w-full`}>
            Browse forums
          </Link>
        </div>
      </main>
    </>
  );
}

function LoadingState() {
  return (
    <>
      <SkipLink />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-screen items-center justify-center overflow-x-hidden bg-thread-bg px-4 text-thread-text"
      >
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="h-6 w-6 animate-spin text-thread-accent" aria-hidden="true" />
          <p className="text-sm text-thread-muted">Opening forum…</p>
        </div>
      </main>
    </>
  );
}

export default function ForumPage({ user, authLoading }: ForumPageProps) {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const loadIdRef = useRef(0);
  const isDesktop = useIsDesktop();
  const keyboardOpen = useKeyboardOpen();

  const [preview, setPreview] = useState<ForumPreview | null>(null);
  const [forum, setForum] = useState<ForumSummary | null>(null);
  const [posts, setPosts] = useState<Paginated<ForumPost> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [postImageAssetId, setPostImageAssetId] = useState<string | null>(null);
  const [commentImageAssetIds, setCommentImageAssetIds] = useState<Record<string, string | null>>({});
  const [mobileView, setMobileView] = useState<ForumMobileView>('posts');
  const [newPostId, setNewPostId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [commentThreads, setCommentThreads] = useState<Record<string, CommentThread>>({});
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [bannerSaving, setBannerSaving] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);

  const signedIn = Boolean(user?.usernameSet);

  useEffect(() => {
    const handleComposeRequest = () => setMobileView('create');
    window.addEventListener('thread:compose-forum-post', handleComposeRequest);

    const routeState = location.state as { openPostComposer?: boolean } | null;
    if (routeState?.openPostComposer) {
      setMobileView('create');
      navigate(location.pathname, { replace: true, state: null });
    }

    return () => {
      window.removeEventListener('thread:compose-forum-post', handleComposeRequest);
    };
  }, [location.key, location.pathname, location.state, navigate]);

  useEffect(() => {
    if (!actionsOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(event.target as Node)) {
        setActionsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActionsOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [actionsOpen]);

  useEffect(() => {
    if (authLoading) return;
    if (user && !user.usernameSet && slug) {
      setPendingForumSlug(slug);
      navigate('/choose-username', { replace: true });
    }
  }, [authLoading, user, slug, navigate]);

  const loadForum = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    setLoading(true);
    setUnavailable(false);
    setActionError(null);
    setNotice(null);
    setPreview(null);
    setForum(null);
    setPosts(null);
    setPostImageAssetId(null);
    setCommentImageAssetIds({});

    if (authLoading || (user && !user.usernameSet)) return;

    if (!slug) {
      setUnavailable(true);
      setLoading(false);
      return;
    }

    try {
      if (!user) {
        const res = await getForumPreview(slug);
        if (loadId !== loadIdRef.current) return;
        if (res.error || !res.data) {
          setUnavailable(true);
        } else {
          setPreview(res.data);
        }
        return;
      }

      const forumRes = await getForum(slug);
      clearPendingForumSlug();
      if (loadId !== loadIdRef.current) return;

      if (forumRes.error || !forumRes.data) {
        setUnavailable(true);
        return;
      }

      setForum(forumRes.data);

      const postsRes = await listPosts({ forumId: forumRes.data.id, limit: POST_LIMIT });
      if (loadId !== loadIdRef.current) return;

      if (postsRes.error || !postsRes.data) {
        setActionError('The conversation could not be loaded. Try again.');
      } else {
        setPosts(postsRes.data);
      }
    } catch {
      if (loadId === loadIdRef.current) {
        setUnavailable(true);
      }
    } finally {
      if (loadId === loadIdRef.current) setLoading(false);
    }
  }, [authLoading, slug, user]);

  useEffect(() => {
    void loadForum();
    return () => {
      loadIdRef.current += 1;
    };
  }, [loadForum]);

  useEffect(() => {
    if (!newPostId) return;
    const frame = requestAnimationFrame(() => {
      const article = document.getElementById(`forum-post-${newPostId}`);
      if (!article) return;
      const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      article.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [newPostId, mobileView]);

  const loadComments = useCallback(async (postId: string, cursor?: ForumCursor) => {
    setCommentThreads((current) => ({
      ...current,
      [postId]: {
        ...(current[postId] ?? EMPTY_COMMENT_THREAD),
        loading: true,
        error: null,
      },
    }));

    const res = await listComments({ postId, cursor, limit: COMMENT_LIMIT });
    if (!res.data || res.error) {
      setCommentThreads((current) => ({
        ...current,
        [postId]: {
          ...(current[postId] ?? EMPTY_COMMENT_THREAD),
          loading: false,
          error: 'Comments could not be loaded. Try again.',
        },
      }));
      return;
    }

    setCommentThreads((current) => {
      const existing = current[postId] ?? EMPTY_COMMENT_THREAD;
      return {
        ...current,
        [postId]: {
          items: cursor ? [...existing.items, ...res.data!.items] : res.data!.items,
          nextCursor: res.data!.nextCursor,
          hasMore: res.data!.hasMore,
          loading: false,
          loaded: true,
          error: null,
        },
      };
    });
  }, []);

  const toggleComments = useCallback(
    (postId: string) => {
      const isOpen = Boolean(expanded[postId]);
      setExpanded((current) => ({ ...current, [postId]: !isOpen }));
      const thread = commentThreads[postId] ?? EMPTY_COMMENT_THREAD;
      if (!isOpen && !thread.loaded && !thread.loading) {
        void loadComments(postId);
      }
    },
    [commentThreads, expanded, loadComments]
  );

  const handleSignIn = async () => {
    if (!slug) return;
    setPendingForumSlug(slug);
    setBusy(true);
    try {
      await signInWithGoogle();
    } finally {
      setBusy(false);
    }
  };

  const handleMembership = async () => {
    if (!forum || busy) return;
    setBusy(true);
    setActionError(null);
    setNotice(null);

    const res = forum.isMember ? await leaveForum(forum.id) : await joinForum(forum.id);
    if (res.error) {
      setActionError(actionErrorMessage(res.error));
    } else {
      setForum((current) =>
        current
          ? {
              ...current,
              isMember: !current.isMember,
              memberCount: Math.max(0, current.memberCount + (current.isMember ? -1 : 1)),
            }
          : current
      );
      setNotice(forum.isMember ? 'You left the forum.' : 'You joined the forum.');
    }
    setBusy(false);
  };

  const handleBannerFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !forum || !forum.canManageBanner || bannerSaving) return;

    setBannerSaving(true);
    setActionError(null);
    setNotice(null);

    const uploaded = await uploadValidatedImage({
      file,
      kind: 'forumImage',
      bucket: 'forum-images',
      scopeId: forum.id,
    });
    if (uploaded.error || !uploaded.data) {
      setActionError(uploaded.error?.message ?? 'The banner could not be uploaded.');
      setBannerSaving(false);
      return;
    }

    const saved = await setForumBanner(forum.id, uploaded.data);
    if (saved.error) {
      setActionError(actionErrorMessage(saved.error));
    } else {
      setForum((current) =>
        current ? { ...current, bannerImageAssetId: uploaded.data } : current
      );
      setNotice('Forum banner updated.');
    }
    setBannerSaving(false);
  };

  const handleBannerRemove = async () => {
    if (!forum || !forum.canManageBanner || bannerSaving) return;

    setBannerSaving(true);
    setActionError(null);
    setNotice(null);
    const saved = await setForumBanner(forum.id, null);
    if (saved.error) {
      setActionError(actionErrorMessage(saved.error));
    } else {
      setForum((current) =>
        current ? { ...current, bannerImageAssetId: null } : current
      );
      setNotice('Forum banner removed.');
    }
    setBannerSaving(false);
  };

  const handleCreatePost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!forum || busy) return;

    const title = newTitle.trim();
    const body = newBody.trim();
    if (!title || !body) return;

    setBusy(true);
    setActionError(null);
    setNotice(null);

    const res = await createPost({
      forumId: forum.id,
      title,
      body,
      imageAssetId: postImageAssetId ?? undefined,
    });
    if (!res.data || res.error) {
      setActionError(actionErrorMessage(res.error));
    } else {
      setPosts((current) =>
        current ? { ...current, items: [res.data!, ...current.items] } : current
      );
      setNewTitle('');
      setNewBody('');
      setPostImageAssetId(null);
      setMobileView('posts');
      setNewPostId(res.data!.id);
      setNotice('Your post was added.');
    }
    setBusy(false);
  };

  const handleCreateComment = async (event: FormEvent<HTMLFormElement>, postId: string) => {
    event.preventDefault();
    if (busy) return;

    const body = (commentDrafts[postId] ?? '').trim();
    if (!body) return;

    setBusy(true);
    setActionError(null);
    setNotice(null);

    const res = await createComment({
      postId,
      body,
      imageAssetId: commentImageAssetIds[postId] ?? undefined,
    });
    if (!res.data || res.error) {
      setActionError(actionErrorMessage(res.error));
    } else {
      setCommentThreads((current) => {
        const existing = current[postId] ?? EMPTY_COMMENT_THREAD;
        return {
          ...current,
          [postId]: { ...existing, items: [...existing.items, res.data!] },
        };
      });
      setPosts((current) =>
        current
          ? {
              ...current,
              items: current.items.map((post) =>
                post.id === postId ? { ...post, commentCount: post.commentCount + 1 } : post
              ),
            }
          : current
      );
      setCommentDrafts((current) => ({ ...current, [postId]: '' }));
      setCommentImageAssetIds((current) => ({ ...current, [postId]: null }));
      setNotice('Your comment was added.');
    }
    setBusy(false);
  };

  const handleLoadMorePosts = async () => {
    if (!forum || !posts?.nextCursor || busy) return;
    setBusy(true);
    setActionError(null);

    const res = await listPosts({ forumId: forum.id, cursor: posts.nextCursor, limit: POST_LIMIT });
    if (!res.data || res.error) {
      setActionError(actionErrorMessage(res.error));
    } else {
      setPosts((current) =>
        current
          ? {
              items: [...current.items, ...res.data!.items],
              nextCursor: res.data!.nextCursor,
              hasMore: res.data!.hasMore,
            }
          : current
      );
    }
    setBusy(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setActionError(null);
    setNotice(null);

    const res =
      deleteTarget.kind === 'post'
        ? await deletePost(deleteTarget.id)
        : await deleteComment(deleteTarget.id);

    if (res.error) {
      setActionError(actionErrorMessage(res.error));
    } else if (deleteTarget.kind === 'post') {
      setPosts((current) =>
        current
          ? { ...current, items: current.items.filter((post) => post.id !== deleteTarget.id) }
          : current
      );
      setNotice('Your post was removed.');
    } else {
      setCommentThreads((current) => {
        const entries = Object.entries(current);
        const next: Record<string, CommentThread> = {};
        for (const [postId, thread] of entries) {
          next[postId] = {
            ...thread,
            items: thread.items.filter((comment) => comment.id !== deleteTarget.id),
          };
        }
        return next;
      });
      setPosts((current) =>
        current
          ? {
              ...current,
              items: current.items.map((post) =>
                commentThreads[post.id]?.items.some((comment) => comment.id === deleteTarget.id)
                  ? { ...post, commentCount: Math.max(0, post.commentCount - 1) }
                  : post
              ),
            }
          : current
      );
      setNotice('Your comment was removed.');
    }
    setDeleteTarget(null);
    setBusy(false);
  };

  const handleReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reportTarget || busy) return;

    const reason = reportReason.trim();
    if (!reason) return;

    setBusy(true);
    setActionError(null);
    setNotice(null);

    const res = await reportForumContent({
      kind: reportTarget.kind,
      targetId: reportTarget.targetId,
      forumId: reportTarget.forumId,
      reason,
    });

    if (!res.data || res.error) {
      setActionError(actionErrorMessage(res.error));
    } else {
      setReportTarget(null);
      setReportReason('');
      setNotice('Thanks. Your report was submitted.');
    }
    setBusy(false);
  };

  const shareUrl = useMemo(() => {
    if (!forum) return '';
    return typeof window === 'undefined'
      ? `/f/${forum.slug}`
      : `${window.location.origin}/f/${forum.slug}`;
  }, [forum]);

  const shareMessage = useMemo(() => {
    if (!forum) return '';
    return `Join the ${forum.name} forum on Thread: ${shareUrl}`;
  }, [forum, shareUrl]);

  const handleShare = async () => {
    setActionError(null);
    setNotice(null);

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${forum?.name ?? 'Forum'} on Thread`,
          text: shareMessage,
          url: shareUrl,
        });
        setNotice('Copied');
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }

    const result = await copyTextToClipboard(shareMessage);
    setNotice(result.success ? 'Copied' : 'The link could not be copied.');
  };

  if (authLoading || (user && !user.usernameSet)) return <LoadingState />;
  if (unavailable) return <ForumUnavailable />;
  if (loading) return <LoadingState />;

  if (!signedIn && preview) {
    return (
      <>
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-h-screen overflow-x-hidden bg-thread-bg px-4 py-10 text-thread-text"
        >
          <div className="mx-auto w-full max-w-xl animate-thread-in space-y-6">
          <Link
            to="/forums"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Browse forums
          </Link>

          <section className="thread-card relative isolate space-y-5 overflow-hidden p-6 sm:p-8" aria-labelledby="forum-preview-title">
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{ backgroundImage: bannerGradient(preview.slug) }}
            />
            <ForumBannerImage slug={preview.slug} />
            <div aria-hidden="true" className="absolute inset-0 bg-thread-surface/60" />
            <div className="relative space-y-5">
            <div className="space-y-2 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-thread-gradient text-lg font-bold text-thread-bubble-mine-text shadow-thread-glow">
                T
              </div>
              <h1 id="forum-preview-title" className="text-2xl font-bold tracking-tight">
                {preview.name}
              </h1>
              <p className="font-mono text-sm text-thread-muted">/{preview.slug}</p>
            </div>

            <p className="text-center text-sm leading-6 text-thread-text">{preview.description}</p>

            <p className="flex items-center justify-center gap-2 text-sm text-thread-muted">
              <Users className="h-4 w-4" aria-hidden="true" />
              {preview.memberCount} {preview.memberCount === 1 ? 'member' : 'members'}
            </p>

            <button
              type="button"
              onClick={handleSignIn}
              disabled={busy}
              className={`${primaryButton} w-full`}
            >
              {busy ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Signing in…
                </>
              ) : (
                'Sign in with Google to join'
              )}
            </button>
            </div>
          </section>
          </div>
        </main>
      </>
    );
  }

  if (!signedIn || !forum) return <ForumUnavailable />;

  const currentUserId = user?.id ?? '';

  const composer = (variant: 'desktop' | 'mobile') =>
    forum.isMember ? (
      <form onSubmit={handleCreatePost} className="thread-card space-y-3 p-4 sm:p-5">
        <h2 className="text-base font-bold">Start a post</h2>
        <label className="sr-only" htmlFor={`${variant}-forum-post-title`}>
          Post title
        </label>
        <input
          id={`${variant}-forum-post-title`}
          name={`${variant}-forum-post-title`}
          autoComplete="off"
          className={fieldClass}
          maxLength={TITLE_LIMIT}
          placeholder="Title…"
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          disabled={busy}
        />
        <label className="sr-only" htmlFor={`${variant}-forum-post-body`}>
          Post body
        </label>
        <textarea
          id={`${variant}-forum-post-body`}
          name={`${variant}-forum-post-body`}
          autoComplete="off"
          className={`${fieldClass} min-h-24 resize-y`}
          maxLength={POST_LIMIT_BYTES}
          placeholder="Share an update or ask a question…"
          value={newBody}
          onChange={(event) => setNewBody(event.target.value)}
          disabled={busy}
        />
        <ForumAttachmentControl
          forumId={forum.id}
          assetId={postImageAssetId}
          onChange={setPostImageAssetId}
          disabled={busy}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-thread-muted">{newBody.length}/{POST_LIMIT_BYTES}</span>
          <button type="submit" className={primaryButton} disabled={busy || !newTitle.trim() || !newBody.trim()}>
            Post
          </button>
        </div>
      </form>
    ) : (
      <div className="thread-card space-y-3 p-4 sm:p-5">
        <h2 className="text-base font-bold">Join to post</h2>
        <p className="text-sm leading-6 text-thread-muted">
          Join this forum to post, comment, and attach images.
        </p>
        <ForumAttachmentControl
          forumId={forum.id}
          assetId={null}
          onChange={() => {}}
          disabled
          label="Attach image"
        />
      </div>
    );

  const postsSection = () => (
    <section
      aria-labelledby="forum-posts-heading"
      className={`thread-scrollbar space-y-4 pb-[calc(132px+env(safe-area-inset-bottom))] md:pb-0 ${
        isDesktop ? 'md:max-h-[calc(100vh-12rem)] md:overflow-y-auto md:pr-2' : ''
      }`}
    >
      <h2 id="forum-posts-heading" className="text-base font-bold">
        Posts
      </h2>

      {posts?.items.length === 0 && (
        <p className="rounded-xl border border-thread-border bg-thread-surface px-4 py-8 text-center text-sm text-thread-muted">
          No posts yet.
        </p>
      )}

      {posts?.items.map((post) => {
        const thread = commentThreads[post.id] ?? EMPTY_COMMENT_THREAD;
        const isOwn = post.authorId === currentUserId;
        const isExpanded = Boolean(expanded[post.id]);

        return (
          <article
            id={`forum-post-${post.id}`}
            key={post.id}
            className="thread-card space-y-4 p-4 sm:p-5"
          >
            <ForumAuthor
              authorId={post.authorId}
              displayName={post.authorDisplayName}
              username={post.authorUsername}
              avatarSeed={post.authorAvatarSeed}
              avatarAssetId={post.authorAvatarAssetId}
              currentUserId={currentUserId}
              when={formatWhen(post.createdAt)}
              edited={Boolean(post.editedAt)}
            />

            <div className="space-y-2">
              <h3 className="text-lg font-bold leading-snug">{post.title}</h3>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-thread-text">
                {post.body}
              </p>
              {post.imageAssetId && (
                <ForumImage
                  assetId={post.imageAssetId}
                  alt={`Image in ${post.title}`}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => toggleComments(post.id)}
                aria-expanded={isExpanded}
                aria-controls={`comments-${post.id}`}
                className={secondaryButton}
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Comments ({post.commentCount})
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {isOwn ? (
                <button
                  type="button"
                  onClick={() => setDeleteTarget({ kind: 'post', id: post.id })}
                  className={secondaryButton}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Delete
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReportTarget({ kind: 'post', targetId: post.id, forumId: forum.id });
                    setReportReason('');
                  }}
                  className={secondaryButton}
                >
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  Report
                </button>
              )}
            </div>

            {deleteTarget?.kind === 'post' && deleteTarget.id === post.id && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-thread-border bg-thread-surface-2 px-3 py-2 text-sm">
                <span>Delete this post?</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className={secondaryButton}
                  >
                    Cancel
                  </button>
                  <button type="button" onClick={handleConfirmDelete} className={primaryButton} disabled={busy}>
                    Delete
                  </button>
                </div>
              </div>
            )}

            {isExpanded && (
              <div id={`comments-${post.id}`} className="space-y-3 border-t border-thread-border pt-4">
                {thread.error && <p className="text-sm text-thread-text">{thread.error}</p>}

                {thread.items.map((comment) => {
                  const commentOwn = comment.authorId === currentUserId;
                  return (
                    <div key={comment.id} className="space-y-2 rounded-xl bg-thread-surface-2 px-3 py-3">
                      <ForumAuthor
                        compact
                        authorId={comment.authorId}
                        displayName={comment.authorDisplayName}
                        username={comment.authorUsername}
                        avatarSeed={comment.authorAvatarSeed}
                        avatarAssetId={comment.authorAvatarAssetId}
                        currentUserId={currentUserId}
                        when={formatWhen(comment.createdAt)}
                      />
                      <p className="whitespace-pre-wrap break-words text-sm leading-6">{comment.body}</p>
                      {comment.imageAssetId && (
                        <ForumImage
                          assetId={comment.imageAssetId}
                          alt={`Image in ${comment.authorDisplayName ?? comment.authorUsername ?? 'comment'}'s comment`}
                          className="max-h-56"
                        />
                      )}
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {commentOwn ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'comment', id: comment.id })}
                            className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReportTarget({
                                kind: 'comment',
                                targetId: comment.id,
                                forumId: forum.id,
                              });
                              setReportReason('');
                            }}
                            className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
                          >
                            Report
                          </button>
                        )}
                      </div>

                      {deleteTarget?.kind === 'comment' && deleteTarget.id === comment.id && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-thread-border px-2 py-1.5 text-xs">
                          <span>Delete this comment?</span>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => setDeleteTarget(null)} className="min-h-11 px-2 font-semibold">
                              Cancel
                            </button>
                            <button type="button" onClick={handleConfirmDelete} className="min-h-11 px-2 font-semibold" disabled={busy}>
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {thread.hasMore && (
                  <button
                    type="button"
                    onClick={() => void loadComments(post.id, thread.nextCursor ?? undefined)}
                    disabled={thread.loading}
                    className={secondaryButton}
                  >
                    {thread.loading ? 'Loading…' : 'More comments'}
                  </button>
                )}

                {forum.isMember && (
                  <form onSubmit={(event) => handleCreateComment(event, post.id)} className="space-y-2">
                    <label className="sr-only" htmlFor={`comment-${post.id}`}>
                      Write a comment
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id={`comment-${post.id}`}
                        name={`comment-${post.id}`}
                        autoComplete="off"
                        className={fieldClass}
                        maxLength={COMMENT_LIMIT_BYTES}
                        placeholder="Write a comment…"
                        value={commentDrafts[post.id] ?? ''}
                        onChange={(event) =>
                          setCommentDrafts((current) => ({ ...current, [post.id]: event.target.value }))
                        }
                        disabled={busy}
                      />
                      <button
                        type="submit"
                        className={primaryButton}
                        disabled={busy || !(commentDrafts[post.id] ?? '').trim()}
                      >
                        Reply
                      </button>
                    </div>
                    <ForumAttachmentControl
                      forumId={post.forumId}
                      assetId={commentImageAssetIds[post.id] ?? null}
                      onChange={(assetId) =>
                        setCommentImageAssetIds((current) => ({ ...current, [post.id]: assetId }))
                      }
                      disabled={busy}
                      label="Attach image to comment"
                    />
                  </form>
                )}
              </div>
            )}
          </article>
        );
      })}

      {posts?.hasMore && (
        <button
          type="button"
          onClick={handleLoadMorePosts}
          disabled={busy}
          className={`${secondaryButton} w-full`}
        >
          {busy ? 'Loading…' : 'More posts'}
        </button>
      )}
    </section>
  );

  return (
    <>
      <SkipLink />
      <main
        id="main-content"
        tabIndex={-1}
        className="min-h-screen overflow-x-hidden bg-thread-bg px-3 py-4 text-thread-text sm:px-4 sm:py-6"
      >
        <div className="mx-auto w-full max-w-[1200px] space-y-4 animate-thread-in sm:space-y-5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link
              to="/chats"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to chats
            </Link>
            <Link
              to="/forums"
              className="inline-flex min-h-11 items-center rounded-lg text-sm font-semibold text-thread-muted hover:text-thread-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
            >
              Browse forums
            </Link>
          </div>

          <div className="relative">
            <input
              ref={bannerInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleBannerFile}
              className="hidden"
              aria-label="Upload forum banner"
              disabled={bannerSaving || !forum.canManageBanner}
            />
            <header className="thread-card relative isolate min-h-40 overflow-hidden md:h-40">
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{ backgroundImage: bannerGradient(forum.slug) }}
              />
              <ForumBannerImage
                assetId={forum.bannerImageAssetId}
                slug={forum.slug}
              />
              <div aria-hidden="true" className="absolute inset-0 bg-thread-surface/60" />
              <div className="relative flex h-full w-full flex-col justify-between gap-3 p-4 sm:p-5 md:flex-row md:items-end md:justify-between">
                <div className="flex min-w-0 items-end gap-3">
                  <div
                    aria-hidden="true"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-thread-border bg-thread-surface/90 text-lg font-bold text-thread-text shadow-thread"
                  >
                    {forum.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h1 className="truncate text-2xl font-bold tracking-tight">{forum.name}</h1>
                    <p className="font-mono text-xs text-thread-muted">/{forum.slug}</p>
                    <p className="mt-1 line-clamp-2 text-sm leading-5 text-thread-text">{forum.description}</p>
                    <p className="mt-1 flex items-center gap-2 text-xs text-thread-muted">
                      <Users className="h-4 w-4" aria-hidden="true" />
                      {forum.memberCount} {forum.memberCount === 1 ? 'member' : 'members'}
                    </p>
                  </div>
                </div>
              </div>
            </header>

            <div className="absolute right-4 top-4 z-30" ref={actionsRef}>
              <button
                type="button"
                onClick={() => setActionsOpen((open) => !open)}
                aria-label="Forum actions"
                aria-expanded={actionsOpen}
                aria-haspopup="menu"
                className="thread-focus-ring flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-thread-border bg-thread-surface/90 p-2 text-thread-text shadow-thread transition hover:bg-thread-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2"
              >
                <MoreVertical className="h-5 w-5" aria-hidden="true" />
              </button>

              {actionsOpen && (
                <div
                  className="thread-glass thread-animate-pop absolute right-0 top-full mt-2 w-56 rounded-2xl py-1.5"
                  role="menu"
                  aria-label="Forum actions"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsOpen(false);
                      bannerInputRef.current?.click();
                    }}
                    disabled={bannerSaving || !forum.canManageBanner}
                    title={
                      forum.canManageBanner
                        ? undefined
                        : 'Only forum moderators can upload a banner.'
                    }
                    className={menuItemClass}
                  >
                    <ImageIcon className="h-4 w-4 shrink-0 text-thread-accent-2" aria-hidden="true" />
                    <span>{forum.bannerImageAssetId ? 'Replace banner' : 'Upload banner'}</span>
                  </button>
                  {forum.canManageBanner && forum.bannerImageAssetId && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setActionsOpen(false);
                        void handleBannerRemove();
                      }}
                      disabled={bannerSaving}
                      className={menuItemClass}
                    >
                      <Trash2 className="h-4 w-4 shrink-0 text-thread-accent-2" aria-hidden="true" />
                      <span>Remove banner</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsOpen(false);
                      void handleShare();
                    }}
                    className={menuItemClass}
                  >
                    <Share2 className="h-4 w-4 shrink-0 text-thread-accent-2" aria-hidden="true" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsOpen(false);
                      void handleMembership();
                    }}
                    disabled={busy}
                    className={menuItemClass}
                  >
                    {forum.isMember ? (
                      <LogOut className="h-4 w-4 shrink-0 text-thread-accent-2" aria-hidden="true" />
                    ) : (
                      <LogIn className="h-4 w-4 shrink-0 text-thread-accent-2" aria-hidden="true" />
                    )}
                    <span>{forum.isMember ? 'Leave forum' : 'Join forum'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {actionError && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-thread-border bg-thread-surface px-3 py-2 text-sm text-thread-text">
              <AlertCircle className="h-4 w-4 shrink-0 text-thread-muted" aria-hidden="true" />
              {actionError}
            </div>
          )}
          {notice && (
            <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl border border-thread-border bg-thread-surface px-3 py-2 text-sm text-thread-text">
              <Check className="h-4 w-4 shrink-0 text-thread-accent" aria-hidden="true" />
              {notice}
            </div>
          )}

          {isDesktop ? (
            <div className="grid grid-cols-[360px_minmax(0,1fr)] gap-5">
              <aside className="sticky top-6 self-start space-y-4">
                {composer('desktop')}
              </aside>
              <div className="min-w-0">{postsSection()}</div>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                id="forum-posts-panel"
                role="tabpanel"
                aria-labelledby="forum-tab-posts"
                className={mobileView === 'posts' ? '' : 'hidden'}
              >
                {postsSection()}
              </div>
              <div
                id="forum-create-panel"
                role="tabpanel"
                aria-labelledby="forum-tab-create"
                className={mobileView === 'create' ? '' : 'hidden'}
              >
                {composer('mobile')}
              </div>
            </div>
          )}
        </div>

        {forum.isMember && !keyboardOpen && !isDesktop && (
          <ForumMobileTabs active={mobileView} onChange={setMobileView} />
        )}

        {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex overscroll-contain items-center justify-center bg-thread-bg px-4 py-6"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setReportTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-title"
            className="thread-card w-full max-w-md space-y-4 p-5 sm:p-6"
          >
            <h2 id="report-title" className="text-lg font-bold">Report content</h2>
            <form onSubmit={handleReport} className="space-y-4">
              <label htmlFor="report-reason" className="block text-sm font-semibold">
                What should moderators know?
              </label>
              <textarea
                id="report-reason"
                name="report-reason"
                autoComplete="off"
                autoFocus={
                  typeof window !== 'undefined' &&
                  typeof window.matchMedia === 'function' &&
                  window.matchMedia('(pointer: fine)').matches
                }
                className={`${fieldClass} min-h-24 resize-y`}
                maxLength={500}
                value={reportReason}
                onChange={(event) => setReportReason(event.target.value)}
                disabled={busy}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReportTarget(null)} className={secondaryButton}>
                  Cancel
                </button>
                <button type="submit" className={primaryButton} disabled={busy || !reportReason.trim()}>
                  Submit report
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </main>
    </>
  );
}
