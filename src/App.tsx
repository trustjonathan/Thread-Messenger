import { useEffect, useState, useCallback, lazy, Suspense, type ReactNode } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from 'react-router-dom';
import { flushQueuedMessages, onAuthChange, updateLastSeen } from '@/lib/apiClient';
import { getPendingInviteCode } from '@/lib/inviteStorage';
import { getPendingForumSlug } from '@/lib/forumStorage';
import { applyTheme, readThemeOverride, resolveDarkTheme } from '@/lib/theme';
import type { CurrentUser } from '@/types/api';
import { AppShell, getLastAppSection } from '@/components/layout/AppShell';

// Pages
const SignInPage = lazy(() => import('./features/auth/SignInPage'));
const ChooseUsernamePage = lazy(() => import('./features/auth/ChooseUsernamePage'));
const NewGroupPage = lazy(() => import('./features/chat/NewGroupPage'));
const TChatPage = lazy(() => import('./features/chat/TChatPage'));
const ChatLayout = lazy(() => import('./components/layout/ChatLayout'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));
const AvatarPage = lazy(() => import('./features/settings/AvatarPage'));

const LandingPage = lazy(() => import('./features/landing/LandingPage'));
const PrivacyPage = lazy(() => import('./features/legal/PrivacyPage'));
const TermsPage = lazy(() => import('./features/legal/TermsPage'));
const HelpPage = lazy(() => import('./features/public/HelpPage'));
const ContactPage = lazy(() => import('./features/public/ContactPage'));
const WhatsNewPage = lazy(() => import('./features/public/WhatsNewPage'));
const CreditsPage = lazy(() => import('./features/public/CreditsPage'));
const InvitePage = lazy(() => import('./features/invite/InviteLandingPage'));
const ForumPage = lazy(() => import('./features/forums/ForumPage'));
const ForumsPage = lazy(() => import('./features/forums/ForumsPage'));

// Context
import { AvatarOverrideProvider } from '@/lib/avatarOverride';

// PWA Components
import InstallPrompt from './pwa/InstallPrompt';
import OfflineBanner from './pwa/OfflineBanner';
import UpdateBanner from './pwa/UpdateBanner';
import NotificationPrompt from './features/settings/NotificationPrompt';

interface ProtectedRouteProps {
  user: CurrentUser | null;
  loading: boolean;
  children: ReactNode;
}

/**
 * Guards protected routes:
 * - Signed out -> /signin
 * - Signed in with usernameSet === false -> /choose-username
 */
function ProtectedRoute({ user, loading, children }: ProtectedRouteProps) {
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/signin" state={{ from: location }} replace />;
  }

  if (!user.usernameSet) {
    return <Navigate to="/choose-username" replace />;
  }

  return <>{children}</>;
}

/**
 * Guards guest-only routes (/ and /signin):
 * - Signed in with usernameSet -> /app (resume the last app section)
 * - Signed in without usernameSet -> /choose-username
 */
function GuestRoute({
  user,
  loading,
  children,
}: {
  user: CurrentUser | null;
  loading: boolean;
  children: ReactNode;
}) {
  if (loading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (user) {
    if (!user.usernameSet) {
      return <Navigate to="/choose-username" replace />;
    }
    const pendingForum = getPendingForumSlug();
    if (pendingForum) {
      return <Navigate to={`/f/${encodeURIComponent(pendingForum)}`} replace />;
    }
    const pendingInvite = getPendingInviteCode();
    if (pendingInvite) {
      return <Navigate to={`/invite/${encodeURIComponent(pendingInvite)}`} replace />;
    }
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
}

/**
 * Guards choose-username route:
 * - Signed out -> /signin
 * - Signed in with usernameSet === true -> /app
 */
function ChooseUsernameRoute({
  user,
  loading,
  children,
}: {
  user: CurrentUser | null;
  loading: boolean;
  children: ReactNode;
}) {
  if (loading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/signin" replace />;
  }

  if (user.usernameSet) {
    const pendingForum = getPendingForumSlug();
    if (pendingForum) {
      return <Navigate to={`/f/${encodeURIComponent(pendingForum)}`} replace />;
    }
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
}

function AppEntryRoute({
  user,
  loading,
}: {
  user: CurrentUser | null;
  loading: boolean;
}) {
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-thread-bg">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-thread-accent-2 border-t-transparent" />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/signin" state={{ from: location }} replace />;
  }
  if (!user.usernameSet) {
    return <Navigate to="/choose-username" replace />;
  }

  const lastSection = getLastAppSection(user.id);
  return (
    <Navigate
      to={lastSection === 'chats' ? '/chats' : lastSection === 'forums' ? '/forums' : '/ai'}
      replace
    />
  );
}

export function App() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
    const updateTheme = () => {
      applyTheme(resolveDarkTheme(readThemeOverride(), colorScheme.matches));
    };

    updateTheme();
    colorScheme.addEventListener('change', updateTheme);
    return () => colorScheme.removeEventListener('change', updateTheme);
  }, []);

  // Auth state listener — onAuthChange fires immediately with INITIAL_SESSION
  useEffect(() => {
    let mounted = true;

    const unsubscribe = onAuthChange((newUser) => {
      if (mounted) {
        setUser(newUser);
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  // Retry durable offline sends when the authenticated app opens or reconnects.
  useEffect(() => {
    if (!user?.id) return;

    const syncQueuedMessages = () => {
      void flushQueuedMessages(user.id).then((result) => {
        if (result.error && result.error.code !== 'NETWORK_ERROR') {
          console.error('[app] Unable to sync queued messages.', result.error);
        }
      });
    };

    syncQueuedMessages();
    window.addEventListener('online', syncQueuedMessages);
    return () => window.removeEventListener('online', syncQueuedMessages);
  }, [user?.id]);

  // Heartbeat: updateLastSeen on app open & every 5 minutes while visible
  const triggerUpdateLastSeen = useCallback(() => {
    if (user) {
      updateLastSeen().catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    // Call on initial mount / login
    triggerUpdateLastSeen();

    // 5 minutes interval while visible
    const INTERVAL_MS = 5 * 60 * 1000;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerUpdateLastSeen();
      }
    }, INTERVAL_MS);

    // Call when tab becomes visible again
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerUpdateLastSeen();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, triggerUpdateLastSeen]);

  return (
    <AvatarOverrideProvider>
      <BrowserRouter>
        <OfflineBanner />
        <UpdateBanner />
        {user?.usernameSet && <NotificationPrompt />}
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            </div>
          }
        >
        <AppShell user={user} authLoading={loading}>
        <Routes>
        {/* The public website remains available at the root for every visitor. */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/app" element={<AppEntryRoute user={user} loading={loading} />} />

        {/* Invite link landing route */}
        <Route path="/invite/:code" element={<InvitePage />} />

        {/* Forum routes */}
        <Route path="/forums" element={<ForumsPage user={user} authLoading={loading} />} />
        <Route path="/f/:slug?" element={<ForumPage user={user} authLoading={loading} />} />

        {/* Public Landing Page */}
        <Route path="/landing" element={<LandingPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/whats-new" element={<WhatsNewPage />} />
        <Route path="/credits" element={<CreditsPage />} />

        {/* Sign In */}
        <Route
          path="/signin"
          element={
            <GuestRoute user={user} loading={loading}>
              <SignInPage />
            </GuestRoute>
          }
        />

        {/* Choose Username */}
        <Route
          path="/choose-username"
          element={
            <ChooseUsernameRoute user={user} loading={loading}>
              <ChooseUsernamePage />
            </ChooseUsernameRoute>
          }
        />

        {/* Specific chat sub-routes — must come BEFORE the wildcard :chatId? pattern
            so that /chats/new and /chats/new-group are matched as literal segments.
            React Router v7 scores static segments higher than dynamic ones, but
            ordering these first makes the intent explicit. */}

        {/* /chats/new – routed through ChatLayout so the sidebar stays visible
            on desktop. ChatLayout detects isNewChatRoute and renders NewChatContent
            in the right pane. On mobile it fills the whole screen. */}
        <Route
          path="/chats/new"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <ChatLayout />
            </ProtectedRoute>
          }
        />
        <Route
          path="/chats/new-group"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <NewGroupPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/t-chat"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <TChatPage />
            </ProtectedRoute>
          }
        />

        {/* Protected Chat Routes */}
        <Route
          path="/chats/:chatId?"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <ChatLayout />
            </ProtectedRoute>
          }
        />
        {/* AI section — ChatLayout renders the desktop pane or mobile full page. */}
        <Route
          path="/ai"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <ChatLayout />
            </ProtectedRoute>
          }
        />

        {/* Settings */}
        <Route
          path="/settings/avatar"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <AvatarPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <SettingsPage />
            </ProtectedRoute>
          }
        />

        {/* Public Legal Pages */}
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />

        {/* Catch-all fallback */}
        <Route
          path="*"
          element={
            <Navigate
              to={user ? (user.usernameSet ? '/app' : '/choose-username') : '/signin'}
              replace
            />
          }
        />
      </Routes>
        </AppShell>
        </Suspense>
      <InstallPrompt />
    </BrowserRouter>
    </AvatarOverrideProvider>
  );
}

export default App;
