import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, MessageSquarePlus, Sparkles, Users } from 'lucide-react';
import {
  listConversations,
  markDelivered,
  subscribeToUserMessages,
} from '@/lib/apiClient';
import type { ConversationSummary, CurrentUser, Message } from '@/types/api';
import {
  useSetAvatarSeedOverride,
  useSetAvatarSeedOverrides,
} from '@/lib/avatarOverride';
import { useMediaQuery } from '@/hooks/useMediaQuery';

export type AppSection = 'chats' | 'forums' | 'ai';

interface AppShellContextValue {
  currentUser: CurrentUser | null;
  chats: ConversationSummary[];
  isLoading: boolean;
  isRefreshing: boolean;
  errorCode: string | null;
  unreadTotal: number;
  mobileNavigationVisible: boolean;
  refreshConversations: (background?: boolean) => Promise<void>;
  updateConversationPreview: (
    conversationId: string,
    lastMessage: { body: string; createdAt: string }
  ) => void;
}

interface AppShellProps {
  user: CurrentUser | null;
  authLoading: boolean;
  children: ReactNode;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

const SECTION_PATHS: Record<AppSection, string> = {
  chats: '/chats',
  forums: '/forums',
  ai: '/ai',
};

const LAST_SECTION_PREFIX = 'thread:last-section:';
const LAST_FORUM_PREFIX = 'thread:last-forum:';

export function getAppSection(pathname: string): AppSection | null {
  if (pathname === '/ai') return 'ai';
  if (pathname === '/forums' || pathname.startsWith('/forums/') || pathname.startsWith('/f/')) {
    return 'forums';
  }
  if (pathname === '/chats' || pathname.startsWith('/chats/')) return 'chats';
  return null;
}

export function getLastAppSection(userId: string): AppSection {
  if (typeof window === 'undefined') return 'chats';
  try {
    const saved = window.localStorage.getItem(`${LAST_SECTION_PREFIX}${userId}`);
    if (saved === 'forums' || saved === 'ai' || saved === 'chats') return saved;
  } catch (error) {
    console.warn('[app-shell] Unable to read the saved app section.', error);
  }
  return 'chats';
}

function saveLastAppSection(userId: string, section: AppSection): void {
  try {
    window.localStorage.setItem(`${LAST_SECTION_PREFIX}${userId}`, section);
  } catch (error) {
    console.warn('[app-shell] Unable to save the current app section.', error);
  }
}

function getLastVisitedForum(userId: string): string | null {
  try {
    return window.localStorage.getItem(`${LAST_FORUM_PREFIX}${userId}`);
  } catch (error) {
    console.warn('[app-shell] Unable to read the last visited forum.', error);
    return null;
  }
}

function saveLastVisitedForum(userId: string, pathname: string): void {
  const slug = pathname.match(/^\/f\/([^/]+)\/?$/)?.[1];
  if (!slug) return;

  try {
    window.localStorage.setItem(
      `${LAST_FORUM_PREFIX}${userId}`,
      decodeURIComponent(slug)
    );
  } catch (error) {
    console.warn('[app-shell] Unable to save the last visited forum.', error);
  }
}

function isAppPath(pathname: string): boolean {
  return getAppSection(pathname) !== null;
}

function isStandaloneApp(): boolean {
  return (
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function getActiveConversationId(pathname: string): string | null {
  const match = pathname.match(/^\/chats\/([^/]+)\/?$/);
  if (!match || match[1] === 'new' || match[1] === 'new-group') return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function AppNavigation({
  section,
  unreadTotal,
  showAction,
  onNewChat,
  onNewPost,
}: {
  section: AppSection;
  unreadTotal: number;
  showAction: boolean;
  onNewChat: () => void;
  onNewPost: () => void;
}) {
  const unreadLabel = unreadTotal > 99 ? '99+' : String(unreadTotal);

  return (
    <>
      <nav
        aria-label="App navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(64px+env(safe-area-inset-bottom))] items-start justify-around border-t border-thread-border bg-thread-surface/95 pb-[env(safe-area-inset-bottom)] pt-1.5 text-thread-muted shadow-thread backdrop-blur lg:inset-y-0 lg:left-0 lg:right-auto lg:h-dvh lg:w-16 lg:flex-col lg:items-center lg:justify-start lg:gap-2 lg:border-r lg:border-t-0 lg:pb-4 lg:pt-4"
      >
        {/* Router history is intentional so browser and Android Back can return through sections. */}
        {(
          [
            ['chats', 'Chats', MessageCircle],
            ['forums', 'Forums', Users],
            ['ai', 'AI', Sparkles],
          ] as const
        ).map(([item, label, Icon]) => {
          const active = section === item;
          const badge = item === 'chats' && unreadTotal > 0;
          return (
            <Link
              key={item}
              to={SECTION_PATHS[item]}
              aria-label={
                badge ? `${label}, ${unreadTotal} unread messages` : label
              }
              aria-current={active ? 'page' : undefined}
              className={`relative inline-flex min-h-11 min-w-16 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 lg:min-h-14 lg:min-w-12 lg:w-14 ${
                active
                  ? 'bg-thread-soft text-thread-accent-2'
                  : 'hover:bg-thread-surface-2 hover:text-thread-text'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
              {badge && (
                <span
                  className="absolute right-1 top-0 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-thread-accent px-1 text-[9px] font-bold leading-none text-thread-bubble-mine-text lg:right-0"
                  aria-hidden="true"
                >
                  {unreadLabel}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      {showAction && section !== 'ai' && (
        <button
          type="button"
          onClick={section === 'chats' ? onNewChat : onNewPost}
          aria-label={section === 'chats' ? 'New chat' : 'New post'}
          title={section === 'chats' ? 'New chat' : 'New post'}
          className="thread-fab thread-focus-ring fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-30 flex min-h-14 min-w-14 items-center justify-center gap-2 rounded-full bg-thread-accent px-4 font-semibold text-thread-bubble-mine-text shadow-thread hover:brightness-110 focus:ring-2 focus:ring-thread-accent lg:bottom-6 lg:right-8"
        >
          <MessageSquarePlus className="h-5 w-5" aria-hidden="true" />
          <span className="sr-only">
            {section === 'chats' ? 'New chat' : 'New post'}
          </span>
        </button>
      )}
    </>
  );
}

export function AppShell({ user, authLoading, children }: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const setAvatarSeedOverride = useSetAvatarSeedOverride();
  const setAvatarSeedOverrides = useSetAvatarSeedOverrides();
  const [chats, setChats] = useState<ConversationSummary[]>([]);
  const [chatsOwnerId, setChatsOwnerId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [appNotice, setAppNotice] = useState<string | null>(null);
  const handledInitialRouteRef = useRef(false);
  const section = getAppSection(location.pathname);
  const appActive = Boolean(user?.usernameSet && isAppPath(location.pathname));
  const activeConversationId = getActiveConversationId(location.pathname);
  const activeConversationIdRef = useRef(activeConversationId);
  activeConversationIdRef.current = activeConversationId;
  const hideMobileNavigation =
    !isDesktop && (Boolean(activeConversationId) || keyboardOpen);

  const refreshConversations = useCallback(
    async (background = false) => {
      if (!user?.id || !appActive) return;
      if (!background) setIsRefreshing(true);
      setErrorCode(null);
      try {
        const result = await listConversations();
        if (result.error) {
          setChats([]);
          setChatsOwnerId(user.id);
          setErrorCode(result.error.code);
        } else {
          setChats(result.data);
          setChatsOwnerId(user.id);
          setAvatarSeedOverrides(
            result.data
              .filter((conversation) => conversation.kind === 'direct' && conversation.otherUser?.id)
              .map((conversation) => ({
                userId: conversation.otherUser!.id,
                avatarSeed: conversation.otherUser!.avatarSeed ?? null,
              }))
          );
        }
      } catch {
        setChats([]);
        setChatsOwnerId(user.id);
        setErrorCode('OPERATION_FAILED');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [appActive, setAvatarSeedOverrides, user?.id]
  );

  useEffect(() => {
    if (!appActive || !user?.id) {
      setChats([]);
      setChatsOwnerId(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    void refreshConversations();
  }, [appActive, refreshConversations, user?.id]);

  useEffect(() => {
    if (!appActive || !user?.id) return;

    const unsubscribe = subscribeToUserMessages(
      user.id,
      (incomingMessage: Message) => {
        const isOwnMessage = incomingMessage.senderId === user.id;
        if (!isOwnMessage) {
          void markDelivered(incomingMessage.conversationId)
            .then((result) => {
              if (result.error) {
                console.error(
                  '[app-shell] Unable to acknowledge message delivery.',
                  result.error
                );
              }
            })
            .catch((error: unknown) => {
              console.error(
                '[app-shell] Unable to acknowledge message delivery.',
                error
              );
            });
        }

        setChats((previous) =>
          previous.map((conversation) => {
            if (conversation.conversationId !== incomingMessage.conversationId) {
              return conversation;
            }
            const isActive =
              conversation.conversationId === activeConversationIdRef.current;
            return {
              ...conversation,
              lastMessage: {
                id: incomingMessage.id,
                body: incomingMessage.body,
                senderId: incomingMessage.senderId,
                createdAt: incomingMessage.createdAt,
              },
              unreadCount:
                isActive || isOwnMessage
                  ? conversation.unreadCount || 0
                  : (conversation.unreadCount || 0) + 1,
            };
          })
        );
      },
      {
        onResync: () => void refreshConversations(true),
        onUpdate: () => void refreshConversations(true),
        onDelete: () => void refreshConversations(true),
        onReceipt: () => void refreshConversations(true),
        onProfileUpdate: (profile) => {
          setAvatarSeedOverride(profile.userId, profile.avatarSeed);
        },
      }
    );

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [
    appActive,
    refreshConversations,
    setAvatarSeedOverride,
    user?.id,
  ]);

  useEffect(() => {
    if (!user?.usernameSet || authLoading) return;

    if (!handledInitialRouteRef.current) {
      handledInitialRouteRef.current = true;
      if (isStandaloneApp() && location.pathname === '/chats') {
        const lastSection = getLastAppSection(user.id);
        if (lastSection !== 'chats') {
          navigate(SECTION_PATHS[lastSection], { replace: true });
          return;
        }
      }
    }

    if (section) saveLastAppSection(user.id, section);
    saveLastVisitedForum(user.id, location.pathname);
  }, [authLoading, location.pathname, navigate, section, user?.id, user?.usernameSet]);

  useEffect(() => {
    if (!appNotice) return;
    const timeout = window.setTimeout(() => setAppNotice(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [appNotice]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (isDesktop || !viewport) {
      setKeyboardOpen(false);
      return;
    }
    const updateKeyboardState = () => {
      setKeyboardOpen(window.innerHeight - viewport.height > 150);
    };
    updateKeyboardState();
    viewport.addEventListener('resize', updateKeyboardState);
    return () => viewport.removeEventListener('resize', updateKeyboardState);
  }, [isDesktop]);

  const updateConversationPreview = useCallback(
    (
      conversationId: string,
      lastMessage: { body: string; createdAt: string }
    ) => {
      setChats((previous) =>
        previous.map((conversation) =>
          conversation.conversationId === conversationId
            ? {
                ...conversation,
                lastMessage: {
                  id: '',
                  body: lastMessage.body,
                  senderId: user?.id ?? '',
                  createdAt: lastMessage.createdAt,
                },
                unreadCount:
                  conversation.conversationId === activeConversationId
                    ? 0
                    : conversation.unreadCount || 0,
              }
            : conversation
        )
      );
    },
    [activeConversationId, user?.id]
  );

  const currentUserChats =
    user?.id && chatsOwnerId === user.id ? chats : [];
  const isChatDataLoading =
    authLoading ||
    isLoading ||
    Boolean(appActive && user?.id && chatsOwnerId !== user.id);
  const unreadTotal = currentUserChats.reduce(
    (total, conversation) => total + (conversation.unreadCount || 0),
    0
  );
  const showChrome = appActive && Boolean(section);
  const mobileNavConsumesSpace =
    showChrome && !hideMobileNavigation && !isDesktop;
  const contextValue = useMemo<AppShellContextValue>(
    () => ({
      currentUser: user,
      chats: currentUserChats,
      isLoading: isChatDataLoading,
      isRefreshing,
      errorCode,
      unreadTotal,
      mobileNavigationVisible: showChrome && !hideMobileNavigation && !isDesktop,
      refreshConversations,
      updateConversationPreview,
    }),
    [
      currentUserChats,
      errorCode,
      isChatDataLoading,
      isRefreshing,
      showChrome,
      hideMobileNavigation,
      isDesktop,
      refreshConversations,
      unreadTotal,
      updateConversationPreview,
      user,
    ]
  );

  const hideNavigation = hideMobileNavigation;
  const showMobileNavigation = showChrome && !hideNavigation;
  const showDesktopNavigation = showChrome;

  const handleNewPost = () => {
    if (location.pathname.startsWith('/f/')) {
      window.dispatchEvent(new Event('thread:compose-forum-post'));
      return;
    }

    const lastForum = user?.id ? getLastVisitedForum(user.id) : null;
    if (lastForum) {
      navigate(`/f/${encodeURIComponent(lastForum)}`, {
        state: { openPostComposer: true },
      });
    } else {
      setAppNotice('Open and join a forum before creating a post.');
    }
  };

  const showContextAction =
    section === 'chats'
      ? location.pathname !== '/chats/new' &&
        location.pathname !== '/chats/new-group'
      : section === 'forums';

  return (
    <AppShellContext.Provider value={contextValue}>
      <div
        className={
          showChrome
            ? `min-h-dvh w-full lg:pl-16 ${
                mobileNavConsumesSpace
                  ? 'pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-0'
                  : ''
              }`
            : undefined
        }
      >
        {children}
      </div>
      {showMobileNavigation && section && (
        <div className="lg:hidden">
          <AppNavigation
            section={section}
            unreadTotal={unreadTotal}
            showAction={showContextAction}
            onNewChat={() => navigate('/chats/new')}
            onNewPost={handleNewPost}
          />
        </div>
      )}
      {showDesktopNavigation && section && (
        <div className="hidden lg:block">
          <AppNavigation
            section={section}
            unreadTotal={unreadTotal}
            showAction={showContextAction}
            onNewChat={() => navigate('/chats/new')}
            onNewPost={handleNewPost}
          />
        </div>
      )}
      {appNotice && (
        <p
          className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl bg-thread-surface px-4 py-3 text-center text-sm text-thread-text shadow-thread lg:bottom-6 lg:left-24 lg:translate-x-0"
          role="status"
        >
          {appNotice}
        </p>
      )}
    </AppShellContext.Provider>
  );
}

export function useAppShell(): AppShellContextValue {
  const context = useContext(AppShellContext);
  if (!context) throw new Error('useAppShell must be used inside AppShell.');
  return context;
}
