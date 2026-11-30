import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { ChatPane } from './ChatPane';
import { EmptyState } from './EmptyState';
import { NewChatContent } from '@/features/chat/NewChatPage';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { useResizableSidebar } from '@/hooks/useResizableSidebar';
import { InviteFriendsModal } from '@/features/chat/components/InviteFriendsModal';
import { useAppShell } from './AppShell';

// The AI pane pulls in the markdown/KaTeX renderer. Load it only when the
// user opens Thread AI so the chat shell stays a smaller initial download.
const AiChat = lazy(() =>
  import('./AiChat').then((module) => ({ default: module.AiChat }))
);

export default function ChatLayout() {
  const { chatId } = useParams<{ chatId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isDesktop = useIsDesktop();
  const isAiRoute = location.pathname === '/ai';
  const isNewChatRoute = location.pathname === '/chats/new';
  const { width, dragging, handleProps } = useResizableSidebar();
  const {
    chats,
    currentUser,
    isLoading,
    isRefreshing,
    errorCode,
    mobileNavigationVisible,
    refreshConversations,
    updateConversationPreview,
  } = useAppShell();
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);

  const handleSelect = useCallback(
    (id: string) => {
      navigate(`/chats/${id}`);
    },
    [navigate]
  );

  const handleRefresh = () => {
    void refreshConversations();
  };

  const handleRetry = () => {
    void refreshConversations();
  };

  const handleMessageSent = updateConversationPreview;

  const handleBack = () => {
    navigate('/chats');
  };

  const activeConversation = chatId
    ? chats.find((conv) => conv.conversationId === chatId) ?? null
    : null;

  // Keyboard: Esc on desktop closes open chat, AI pane, or new-chat pane
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isDesktop && e.key === 'Escape') {
        if (chatId || isAiRoute || isNewChatRoute) navigate('/chats');
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDesktop, chatId, isAiRoute, isNewChatRoute, navigate]);

  // On desktop the sidebar always stays visible alongside any right-pane view.
  // On mobile only one column is shown at a time:
  //   - no chatId + not special route → sidebar
  //   - chatId present → chat pane only
  //   - /chats/new or /ai → full-page content
  const showSidebar = isDesktop || (!chatId && !isAiRoute && !isNewChatRoute);
  const showChat = isDesktop || !!chatId || isNewChatRoute || isAiRoute;
  const contentHeight = mobileNavigationVisible
    ? 'h-[calc(100dvh-64px-env(safe-area-inset-bottom))] lg:h-dvh'
    : 'h-dvh';

  return (
    <div
      className={`flex ${contentHeight} w-full overflow-hidden bg-thread-bg text-thread-text ${
        dragging ? 'cursor-col-resize select-none' : ''
      }`}
    >
      {showSidebar && (
        <aside
          style={isDesktop ? { width } : undefined}
          className="flex h-full w-full shrink-0 flex-col border-r border-thread-border bg-thread-surface dark:bg-thread-bg"
        >
          <Sidebar
            chats={chats}
            activeId={chatId ?? null}
            onSelect={handleSelect}
            currentUser={currentUser}
            isRefreshing={isRefreshing}
            onRefresh={handleRefresh}
            errorCode={errorCode}
            onRetry={handleRetry}
          />
        </aside>
      )}

      {isDesktop && (
        <div
          {...handleProps}
          title="Drag to resize · double-click to reset"
          className={`relative z-10 -ml-px w-1 shrink-0 cursor-col-resize transition-colors ${
            dragging ? 'thread-gradient-bg' : 'bg-transparent hover:bg-thread-soft'
          }`}
        >
          <span className="absolute inset-y-0 -left-1 -right-1" />
        </div>
      )}

      {showChat && (
        <main className="flex h-full min-w-0 flex-1 flex-col">
          {isLoading ? (
            <div className="flex h-full items-center justify-center" role="status" aria-label="Loading conversations">
              <div className="h-8 w-8 animate-pulse rounded-full border-2 border-thread-soft border-t-thread-accent-2" />
            </div>
          ) : isAiRoute ? (
            /* AI is a pane on desktop and a full page on phones. */
            <Suspense
              fallback={
                <div
                  className="flex h-full items-center justify-center"
                  role="status"
                  aria-label="Loading Thread AI"
                >
                  <div className="h-8 w-8 animate-pulse rounded-full border-2 border-thread-soft border-t-thread-accent-2" />
                </div>
              }
            >
              <AiChat variant="pane" onClose={() => navigate('/chats')} />
            </Suspense>
          ) : isDesktop && isNewChatRoute ? (
            /* Desktop: New-chat search in right pane — sidebar still visible */
            <NewChatContent
              pane
              onNavigate={(id) => navigate(`/chats/${id}`)}
              onBack={() => navigate('/chats')}
            />
          ) : isNewChatRoute ? (
            /* Mobile: New-chat fills the screen (sidebar hidden) */
            <NewChatContent
              onNavigate={(id) => navigate(`/chats/${id}`)}
              onBack={() => navigate('/chats')}
            />
          ) : !chatId && isDesktop ? (
            <EmptyState onInviteClick={() => setIsInviteModalOpen(true)} />
          ) : chatId ? (
            <ChatPane
              chatId={chatId}
              conversation={activeConversation}
              onBack={handleBack}
              onMessageSent={handleMessageSent}
            />
          ) : (
            <EmptyState />
          )}
        </main>
      )}

      <InviteFriendsModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
      />
    </div>
  );
}
