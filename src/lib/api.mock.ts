import type {
  ApiError,
  ApiResult,
  AiChatTurn,
  AiChatResponse,
  BlockedUser,
  ConversationSummary,
  CurrentUser,
  Message,
  MessageCursor,
  PaginatedMessages,
  UserProfilePreview,
  ResolvedInvite,
} from '../types/api';
import { mapError, newClientId } from './api';
import type {
  ConversationReceipt,
  MessageDeleteInfo,
  MessageSubscriptionHandlers,
  ProfileUpdate,
} from './api';
import type * as RealApi from './api';

// Re-export mapError and newClientId so the mock module matches the real API surface
export { mapError, newClientId };
export const OFFLINE_MESSAGE_SYNCED_EVENT = 'thread:offline-message-synced';

export async function flushQueuedMessages(): Promise<ApiResult<number>> {
  return { data: 0, error: null };
}

// Simulated latency helper (200 - 400 ms)
const simulateLatency = async (): Promise<void> => {
  const ms = Math.floor(Math.random() * 200) + 200;
  await new Promise((resolve) => setTimeout(resolve, ms));
};

// Seed In-Memory Store
interface MockStore {
  currentUserId: string;
  users: UserProfilePreview[];
  conversations: {
    id: string;
    createdAt: string;
    otherUser: UserProfilePreview;
    lastReadAt: string;
    otherLastReadAt: string;
    otherLastDeliveredAt: string;
  }[];
  messages: Message[];
  blocks: Set<string>;
  inviteCodes: Map<string, string>;
}

// Lifecycle listeners registered through subscribeToUserMessages.
const mockMessageListeners = new Set<(message: Message) => void>();
const mockUpdateListeners = new Set<(message: Message) => void>();
const mockDeleteListeners = new Set<(message: MessageDeleteInfo) => void>();
const mockReceiptListeners = new Set<(receipt: ConversationReceipt) => void>();
const mockProfileListeners = new Set<(profile: ProfileUpdate) => void>();

function emitMockInsert(message: Message): void {
  for (const listener of mockMessageListeners) listener(message);
}

function emitMockUpdate(message: Message): void {
  for (const listener of mockUpdateListeners) listener(message);
}

function emitMockDelete(info: MessageDeleteInfo): void {
  for (const listener of mockDeleteListeners) listener(info);
}

function emitMockReceipt(receipt: ConversationReceipt): void {
  for (const listener of mockReceiptListeners) listener(receipt);
}

function emitMockProfileUpdate(profile: ProfileUpdate): void {
  for (const listener of mockProfileListeners) listener(profile);
}

function normalizeMockHandlers(
  onResyncOrHandlers?: (() => void) | MessageSubscriptionHandlers
): MessageSubscriptionHandlers {
  if (typeof onResyncOrHandlers === 'function') {
    return { onResync: onResyncOrHandlers };
  }
  return onResyncOrHandlers ?? {};
}

const mockUsers: UserProfilePreview[] = [
  { id: '11111111-1111-1111-1111-111111111111', username: 'current_user', displayName: 'Current User' },
  { id: '22222222-2222-2222-2222-222222222222', username: 'alice', displayName: 'Alice Smith', avatarSeed: 'basil' },
  { id: '33333333-3333-3333-3333-333333333333', username: 'bob', displayName: 'Bob Jones', avatarSeed: 'cedar' },
  { id: '44444444-4444-4444-4444-444444444444', username: 'charlie', displayName: 'Charlie Brown', avatarSeed: 'dahlia' },
];

const mockStore: MockStore = {
  currentUserId: '11111111-1111-1111-1111-111111111111',
  users: mockUsers,
  conversations: [
    {
      id: 'conv-1111-2222',
      createdAt: new Date(Date.now() - 3600000 * 24).toISOString(),
      otherUser: mockUsers[1],
      lastReadAt: new Date(Date.now() - 1800000).toISOString(),
      otherLastReadAt: new Date(Date.now() - 1800000).toISOString(),
      otherLastDeliveredAt: new Date(Date.now() - 1800000).toISOString(),
    },
    {
      id: 'conv-1111-3333',
      createdAt: new Date(Date.now() - 3600000 * 12).toISOString(),
      otherUser: mockUsers[2],
      lastReadAt: new Date(Date.now() - 3600000 * 2).toISOString(),
      otherLastReadAt: new Date(Date.now() - 3600000 * 2).toISOString(),
      otherLastDeliveredAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    },
    {
      id: 'conv-1111-4444',
      createdAt: new Date(Date.now() - 3600000 * 4).toISOString(),
      otherUser: mockUsers[3],
      lastReadAt: new Date(Date.now() - 3600000 * 4).toISOString(),
      otherLastReadAt: new Date(Date.now() - 3600000 * 4).toISOString(),
      otherLastDeliveredAt: new Date(Date.now() - 3600000 * 4).toISOString(),
    },
  ],
  messages: [
    {
      id: 'msg-seed-1',
      conversationId: 'conv-1111-2222',
      senderId: '22222222-2222-2222-2222-222222222222',
      clientId: 'cid-seed-1',
      body: 'Hey there! How is the new public contract looking?',
      createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    },
    {
      id: 'msg-seed-2',
      conversationId: 'conv-1111-2222',
      senderId: '11111111-1111-1111-1111-111111111111',
      clientId: 'cid-seed-2',
      body: 'Small, typed, and rock solid!',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
    },
    {
      id: 'msg-seed-read-once',
      conversationId: 'conv-1111-2222',
      senderId: '22222222-2222-2222-2222-222222222222',
      clientId: 'cid-seed-read-once',
      body: 'Read-once seed from Alice',
      createdAt: new Date(Date.now() - 2700000).toISOString(),
      editedAt: null,
      isReadOnce: true,
    },
    {
      id: 'msg-seed-3',
      conversationId: 'conv-1111-3333',
      senderId: '33333333-3333-3333-3333-333333333333',
      clientId: 'cid-seed-3',
      body: 'Are we testing the error triggers with /fail-rate and /fail-op?',
      createdAt: new Date(Date.now() - 1800000).toISOString(),
    },
    {
      id: 'msg-seed-4',
      conversationId: 'conv-1111-4444',
      senderId: '44444444-4444-4444-4444-444444444444',
      clientId: 'cid-seed-4',
      body: 'Welcome to Thread Messenger!',
      createdAt: new Date(Date.now() - 600000).toISOString(),
    },
  ],
  blocks: new Set<string>(),
  inviteCodes: new Map<string, string>([
    ['11111111-1111-1111-1111-111111111111', 'mockcode1234'],
    ['22222222-2222-2222-2222-222222222222', 'alicecode5678'],
  ]),
};

export async function searchUserByUsername(
  username: string
): Promise<ApiResult<UserProfilePreview | null>> {
  await simulateLatency();
  const clean = username.toLowerCase().trim();
  const match = mockStore.users.find((u) => u.username === clean);
  return { data: match || null, error: null };
}

export async function setUsername(
  username: string
): Promise<ApiResult<void>> {
  await simulateLatency();
  const clean = username.toLowerCase().trim();
  if (!clean || clean.length < 3) {
    return { data: null, error: { code: 'VALIDATION_ERROR', message: 'Invalid username format.' } };
  }
  const taken = mockStore.users.some((u) => u.username === clean && u.id !== mockStore.currentUserId);
  if (taken) {
    return { data: null, error: { code: 'USERNAME_TAKEN', message: 'Username is already taken.' } };
  }
  const current = mockStore.users.find((u) => u.id === mockStore.currentUserId);
  if (current) {
    current.username = clean;
  }
  if (mockCurrentUserState) {
    mockCurrentUserState.username = clean;
    mockCurrentUserState.usernameSet = true;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(mockCurrentUserState));
      } catch {
        // ignore
      }
    }
    notifyMockAuth();
  }
  return { data: undefined, error: null };
}

export async function getOrCreateDirectConversation(
  otherUserId: string
): Promise<ApiResult<string>> {
  await simulateLatency();
  const existing = mockStore.conversations.find((c) => c.otherUser.id === otherUserId);
  if (existing) {
    return { data: existing.id, error: null };
  }

  const otherUser = mockStore.users.find((u) => u.id === otherUserId);
  if (!otherUser) {
    return { data: null, error: { code: 'OPERATION_FAILED', message: 'Target user not found.' } };
  }

  const newId = `conv-${mockStore.currentUserId.slice(0, 4)}-${otherUserId.slice(0, 4)}`;
  const now = new Date().toISOString();
  mockStore.conversations.unshift({
    id: newId,
    createdAt: now,
    otherUser,
    lastReadAt: now,
    otherLastReadAt: now,
    otherLastDeliveredAt: now,
  });

  return { data: newId, error: null };
}

export async function listConversations(): Promise<ApiResult<ConversationSummary[]>> {
  await simulateLatency();
  const summaries: ConversationSummary[] = mockStore.conversations.map((c) => {
    const convMsgs = mockStore.messages
      .filter((m) => m.conversationId === c.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const lastMsg = convMsgs[0] || null;
    const unreadCount = convMsgs.filter(
      (m) => m.senderId !== mockStore.currentUserId && new Date(m.createdAt) > new Date(c.lastReadAt)
    ).length;

    return {
      conversationId: c.id,
      createdAt: c.createdAt,
      kind: 'direct',
      title: null,
      description: null,
      createdBy: null,
      avatarSeed: null,
      otherUser: c.otherUser,
      memberCount: 2,
      lastMessage: lastMsg
        ? {
            id: lastMsg.id,
            body: lastMsg.body.slice(0, 100),
            senderId: lastMsg.senderId,
            createdAt: lastMsg.createdAt,
          }
        : null,
      unreadCount,
      lastDeliveredAt: c.otherLastDeliveredAt,
      lastReadAt: c.otherLastReadAt,
    };
  });

  return { data: summaries, error: null };
}

export async function loadMessages(params: {
  conversationId: string;
  cursor?: MessageCursor;
  limit?: number;
}): Promise<ApiResult<PaginatedMessages>> {
  await simulateLatency();
  const pageSize = Math.min(Math.max(params.limit ?? 30, 1), 50);

  let convMsgs = mockStore.messages
    .filter((m) => m.conversationId === params.conversationId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (params.cursor) {
    const cursorTime = new Date(params.cursor.createdAt).getTime();
    convMsgs = convMsgs.filter((m) => {
      const msgTime = new Date(m.createdAt).getTime();
      return msgTime < cursorTime || (msgTime === cursorTime && m.id < params.cursor!.id);
    });
  }

  const hasMore = convMsgs.length > pageSize;
  const messages = hasMore ? convMsgs.slice(0, pageSize) : convMsgs;
  const last = messages[messages.length - 1];

  return {
    data: {
      messages,
      nextCursor: hasMore && last ? { createdAt: last.createdAt, id: last.id } : null,
      hasMore,
    },
    error: null,
  };
}

export async function sendMessage(params: {
  conversationId: string;
  body: string;
  clientId: string;
  isReadOnce?: boolean;
}): Promise<ApiResult<Message>> {
  await simulateLatency();

  // Test error UI triggers for builders
  if (params.body.includes('/fail-rate')) {
    return { data: null, error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded. Please wait before retrying.' } };
  }
  if (params.body.includes('/fail-op')) {
    return { data: null, error: { code: 'OPERATION_FAILED', message: 'The requested operation could not be completed.' } };
  }
  if (params.body.includes('/fail-net')) {
    return { data: null, error: { code: 'NETWORK_ERROR', message: 'Network connection failed.' } };
  }
  if (params.body.includes('/fail-val')) {
    return { data: null, error: { code: 'VALIDATION_ERROR', message: 'Invalid message body.' } };
  }

  // Idempotence check on (senderId, clientId)
  const existing = mockStore.messages.find(
    (m) => m.senderId === mockStore.currentUserId && m.clientId === params.clientId
  );
  if (existing) {
    return { data: existing, error: null };
  }

  const newMsg: Message = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    conversationId: params.conversationId,
    senderId: mockStore.currentUserId,
    clientId: params.clientId,
    body: params.body.trim(),
    createdAt: new Date().toISOString(),
    editedAt: null,
    isReadOnce: params.isReadOnce ?? false,
  };

  mockStore.messages.push(newMsg);
  emitMockInsert(newMsg);

  // Mock has no second signed-in user, so simulate the peer's delivery and read
  // receipts. This gives the composer/tick UI realistic transitions in mock mode.
  const conversation = mockStore.conversations.find((c) => c.id === params.conversationId);
  if (conversation) {
    const deliveredAt = new Date().toISOString();
    setTimeout(() => {
      conversation.otherLastDeliveredAt = deliveredAt;
      emitMockReceipt({
        conversationId: conversation.id,
        userId: conversation.otherUser.id,
        lastDeliveredAt: deliveredAt,
        lastReadAt: conversation.otherLastReadAt,
      });
    }, 1200);
    setTimeout(() => {
      conversation.otherLastReadAt = deliveredAt;
      emitMockReceipt({
        conversationId: conversation.id,
        userId: conversation.otherUser.id,
        lastDeliveredAt: conversation.otherLastDeliveredAt,
        lastReadAt: deliveredAt,
      });
    }, 2600);
  }

  return { data: newMsg, error: null };
}

export async function markRead(conversationId: string): Promise<ApiResult<void>> {
  await simulateLatency();
  const conv = mockStore.conversations.find((c) => c.id === conversationId);
  if (conv) {
    conv.lastReadAt = new Date().toISOString();
    emitMockReceipt({
      conversationId,
      userId: mockStore.currentUserId,
      lastReadAt: conv.lastReadAt,
      lastDeliveredAt: conv.otherLastDeliveredAt,
    });
  }
  return { data: undefined, error: null };
}

export async function markDelivered(conversationId: string): Promise<ApiResult<void>> {
  await simulateLatency();
  const conv = mockStore.conversations.find((c) => c.id === conversationId);
  if (conv) {
    emitMockReceipt({
      conversationId,
      userId: mockStore.currentUserId,
      lastReadAt: conv.lastReadAt,
      lastDeliveredAt: conv.otherLastDeliveredAt,
    });
  }
  return { data: undefined, error: null };
}

export async function editMessage(params: {
  messageId: string;
  body: string;
}): Promise<ApiResult<Message>> {
  await simulateLatency();
  const message = mockStore.messages.find((m) => m.id === params.messageId);
  if (!message) {
    return { data: null, error: { code: 'NOT_FOUND', message: 'Message not found.' } };
  }
  if (message.senderId !== mockStore.currentUserId) {
    return { data: null, error: { code: 'NOT_ALLOWED', message: 'You can only edit your own messages.' } };
  }
  if (Date.now() - Date.parse(message.createdAt) > 15 * 60 * 1000) {
    return { data: null, error: { code: 'VALIDATION_ERROR', message: 'Messages can only be edited for 15 minutes.' } };
  }
  const trimmed = params.body.trim();
  if (!trimmed || trimmed.length > 2000) {
    return { data: null, error: { code: 'VALIDATION_ERROR', message: 'Invalid message body.' } };
  }

  message.body = trimmed;
  message.editedAt = new Date().toISOString();
  emitMockUpdate({ ...message });
  return { data: { ...message }, error: null };
}

export async function deleteMessage(messageId: string): Promise<ApiResult<void>> {
  await simulateLatency();
  const index = mockStore.messages.findIndex((m) => m.id === messageId);
  if (index === -1) {
    return { data: null, error: { code: 'NOT_FOUND', message: 'Message not found.' } };
  }
  const message = mockStore.messages[index];
  if (message.senderId !== mockStore.currentUserId) {
    return { data: null, error: { code: 'NOT_ALLOWED', message: 'You can only delete your own messages.' } };
  }

  mockStore.messages.splice(index, 1);
  emitMockDelete({
    id: message.id,
    clientId: message.clientId,
    conversationId: message.conversationId,
  });
  return { data: undefined, error: null };
}

export async function consumeReadOnce(conversationId: string): Promise<ApiResult<string[]>> {
  await simulateLatency();
  const conv = mockStore.conversations.find((c) => c.id === conversationId);
  if (!conv) return { data: [], error: null };

  const consumedIds: string[] = [];
  mockStore.messages = mockStore.messages.filter((message) => {
    const shouldConsume =
      message.conversationId === conversationId &&
      message.senderId !== mockStore.currentUserId &&
      !!message.isReadOnce &&
      Date.parse(message.createdAt) <= Date.parse(conv.lastReadAt);
    if (!shouldConsume) return true;

    consumedIds.push(message.id);
    emitMockDelete({
      id: message.id,
      clientId: message.clientId,
      conversationId: message.conversationId,
    });
    return false;
  });

  return { data: consumedIds, error: null };
}

export async function blockUser(userId: string): Promise<ApiResult<void>> {
  await simulateLatency();
  mockStore.blocks.add(userId);
  return { data: undefined, error: null };
}

export async function unblockUser(userId: string): Promise<ApiResult<void>> {
  await simulateLatency();
  mockStore.blocks.delete(userId);
  return { data: undefined, error: null };
}

export async function reportContent(_params: {
  messageId?: string;
  userId?: string;
  reason: string;
}): Promise<ApiResult<string>> {
  await simulateLatency();
  return { data: `report-${Date.now()}`, error: null };
}

export async function updateLastSeen(): Promise<ApiResult<void>> {
  await simulateLatency();
  return { data: undefined, error: null };
}

export function subscribeToUserMessages(
  _userId: string,
  onMessage: (message: Message) => void,
  onResyncOrHandlers?: (() => void) | MessageSubscriptionHandlers,
  _client?: unknown
): () => void {
  const handlers = normalizeMockHandlers(onResyncOrHandlers);

  // Fire initial onResync asynchronously on subscription.
  const resyncTimer = setTimeout(() => {
    handlers.onResync?.();
  }, 50);

  mockMessageListeners.add(onMessage);
  if (handlers.onUpdate) mockUpdateListeners.add(handlers.onUpdate);
  if (handlers.onDelete) mockDeleteListeners.add(handlers.onDelete);
  if (handlers.onReceipt) mockReceiptListeners.add(handlers.onReceipt);
  if (handlers.onProfileUpdate) mockProfileListeners.add(handlers.onProfileUpdate);

  // Simulate an incoming peer message every ~20 seconds.
  const intervalId = setInterval(() => {
    const activeConv = mockStore.conversations[0];
    if (activeConv) {
      const simulatedIncoming: Message = {
        id: `mock-incoming-${Date.now()}`,
        conversationId: activeConv.id,
        senderId: activeConv.otherUser.id,
        clientId: newClientId(),
        body: `[Simulated Realtime] Message at ${new Date().toLocaleTimeString()}`,
        createdAt: new Date().toISOString(),
        editedAt: null,
        isReadOnce: false,
      };
      mockStore.messages.push(simulatedIncoming);
      emitMockInsert(simulatedIncoming);
    }
  }, 20000);

  return () => {
    clearTimeout(resyncTimer);
    clearInterval(intervalId);
    mockMessageListeners.delete(onMessage);
    if (handlers.onUpdate) mockUpdateListeners.delete(handlers.onUpdate);
    if (handlers.onDelete) mockDeleteListeners.delete(handlers.onDelete);
    if (handlers.onReceipt) mockReceiptListeners.delete(handlers.onReceipt);
    if (handlers.onProfileUpdate) mockProfileListeners.delete(handlers.onProfileUpdate);
  };
}


export async function getMyInviteCode(): Promise<ApiResult<string>> {
  await simulateLatency();
  const uid = mockStore.currentUserId;
  let code = mockStore.inviteCodes.get(uid);
  if (!code) {
    code = 'mockcode' + Math.random().toString(36).substring(2, 8);
    mockStore.inviteCodes.set(uid, code);
  }
  return { data: code, error: null };
}

export async function regenerateInviteCode(): Promise<ApiResult<string>> {
  await simulateLatency();
  const uid = mockStore.currentUserId;
  const newCode = 'regen' + Math.random().toString(36).substring(2, 9);
  mockStore.inviteCodes.set(uid, newCode);
  return { data: newCode, error: null };
}

export async function resolveInvite(code: string): Promise<ApiResult<ResolvedInvite>> {
  await simulateLatency();
  const clean = code.trim();
  for (const [uid, userCode] of mockStore.inviteCodes.entries()) {
    if (userCode === clean) {
      const user = mockStore.users.find((u) => u.id === uid);
      if (user) {
        return {
          data: {
            username: user.username,
            displayName: user.displayName,
            avatarSeed: user.avatarSeed ?? null,
          },
          error: null,
        };
      }
    }
  }
  return { data: null, error: { code: 'INVALID_INVITE', message: 'This invite link is invalid or has expired.' } };
}

export async function redeemInvite(code: string): Promise<ApiResult<string>> {
  await simulateLatency();
  const clean = code.trim();
  const callerId = mockStore.currentUserId;
  for (const [uid, userCode] of mockStore.inviteCodes.entries()) {
    if (userCode === clean) {
      if (uid === callerId) {
        return { data: null, error: { code: 'INVALID_INVITE', message: 'This invite link is invalid or has expired.' } };
      }
      const pair1 = callerId + ':' + uid;
      const pair2 = uid + ':' + callerId;
      if (mockStore.blocks.has(pair1) || mockStore.blocks.has(pair2)) {
        return { data: null, error: { code: 'INVALID_INVITE', message: 'This invite link is invalid or has expired.' } };
      }
      const user = mockStore.users.find((u) => u.id === uid);
      if (user) {
        return { data: user.username, error: null };
      }
    }
  }
  return { data: null, error: { code: 'INVALID_INVITE', message: 'This invite link is invalid or has expired.' } };
}

// ---------------------------------------------------------------------------
// Mock Authentication & User Management (REQ-AUTH-01)
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'thread_current_user';

function getInitialUser(): CurrentUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return null;
}

let mockCurrentUserState: CurrentUser | null = getInitialUser();

const mockBlockedList: BlockedUser[] = [
  { id: '33333333-3333-3333-3333-333333333333', username: 'bob', displayName: 'Bob Jones' },
];

const mockAuthListeners = new Set<(user: CurrentUser | null) => void>();

function notifyMockAuth() {
  for (const listener of mockAuthListeners) {
    try {
      listener(mockCurrentUserState);
    } catch {
      // ignore
    }
  }
}

export async function signInWithGoogle(): Promise<ApiResult<void>> {
  await simulateLatency();
  mockCurrentUserState = {
    id: '11111111-1111-1111-1111-111111111111',
    username: 'current_user',
    displayName: 'Current User',
    usernameSet: true,
    avatarSeed: mockUsers[0].avatarSeed ?? null,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mockCurrentUserState));
    } catch {
      // ignore
    }
  }
  notifyMockAuth();
  return { data: undefined, error: null };
}

export async function signOut(): Promise<ApiResult<void>> {
  await simulateLatency();
  mockCurrentUserState = null;
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  notifyMockAuth();
  return { data: undefined, error: null };
}

export async function getCurrentUser(): Promise<ApiResult<CurrentUser | null>> {
  return { data: mockCurrentUserState, error: null };
}

export function onAuthChange(callback: (user: CurrentUser | null) => void): () => void {
  mockAuthListeners.add(callback);
  callback(mockCurrentUserState);
  return () => {
    mockAuthListeners.delete(callback);
  };
}

// ---------------------------------------------------------------------------
// Mock Settings Functions (REQ-SETTINGS-01, REQ-SETTINGS-02)
// ---------------------------------------------------------------------------

export async function updateDisplayName(displayName: string): Promise<ApiResult<void>> {
  await simulateLatency();
  const trimmed = displayName.trim();
  if (!trimmed || trimmed.length > 50) {
    return {
      data: null,
      error: { code: 'VALIDATION_ERROR', message: 'Display name must be between 1 and 50 characters.' },
    };
  }
  if (!mockCurrentUserState) {
    return { data: null, error: { code: 'UNAUTHENTICATED', message: 'User is not signed in.' } };
  }
  mockCurrentUserState.displayName = trimmed;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mockCurrentUserState));
    } catch {
      // ignore
    }
  }
  notifyMockAuth();
  return { data: undefined, error: null };
}

export async function listBlockedUsers(): Promise<ApiResult<BlockedUser[]>> {
  await simulateLatency();
  return { data: [...mockBlockedList], error: null };
}

export async function createGroup(): Promise<ApiResult<string>> {
  await simulateLatency();
  return { data: null, error: { code: 'OPERATION_FAILED', message: 'Not implemented in mock' } };
}
export async function addGroupMembers(): Promise<ApiResult<Array<{ username: string; status: string }>>> {
  return { data: null, error: { code: 'OPERATION_FAILED', message: 'Not implemented in mock' } };
}
export async function removeGroupMember(): Promise<ApiResult<void>> {
  return { data: null, error: { code: 'OPERATION_FAILED', message: 'Not implemented in mock' } };
}
export async function renameGroup(): Promise<ApiResult<string>> {
  return { data: null, error: { code: 'OPERATION_FAILED', message: 'Not implemented in mock' } };
}
export async function leaveGroup(): Promise<ApiResult<void>> {
  return { data: null, error: { code: 'OPERATION_FAILED', message: 'Not implemented in mock' } };
}
export async function deleteGroup(): Promise<ApiResult<void>> {
  return { data: null, error: { code: 'OPERATION_FAILED', message: 'Not implemented in mock' } };
}
export async function listGroupMembers(): Promise<ApiResult<import('../types/api').GroupMember[]>> {
  return { data: [], error: null };
}
export async function searchUsersByPrefix(query: string): Promise<ApiResult<import('../types/api').UserProfilePreview[]>> {
  await simulateLatency();
  const clean = query.trim().toLowerCase();
  if (clean.length < 2) return { data: [], error: null };
  const results = mockUsers.filter(
    (user) => user.username.startsWith(clean) && user.id !== mockStore.currentUserId
  );
  return { data: results, error: null };
}
export async function searchMessages(): Promise<ApiResult<Array<{ conversationId: string; messageId: string; body: string; createdAt: string }>>> {
  return { data: [], error: null };
}
export async function setTyping(): Promise<ApiResult<void>> {
  return { data: undefined, error: null };
}
export async function updateAvatarSeed(seed: string): Promise<ApiResult<string>> {
  await simulateLatency();
  const clean = seed.trim();
  if (clean.length > 64) {
    return { data: null, error: { code: 'VALIDATION_ERROR', message: 'Avatar seed is too long.' } };
  }
  const nextSeed = clean || null;

  if (mockCurrentUserState) {
    mockCurrentUserState.avatarSeed = nextSeed;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(mockCurrentUserState));
      } catch {
        // ignore
      }
    }
    notifyMockAuth();
  }

  const current = mockStore.users.find((u) => u.id === mockStore.currentUserId);
  if (current) current.avatarSeed = nextSeed;

  emitMockProfileUpdate({
    userId: mockStore.currentUserId,
    avatarSeed: nextSeed,
    displayName: mockCurrentUserState?.displayName ?? null,
    username: mockCurrentUserState?.username ?? null,
  });

  return { data: clean, error: null };
}
export async function updateGroupDescription(): Promise<ApiResult<string>> {
  return { data: '', error: null };
}
export async function sendAiPrompt(
  prompt: string,
  _history: AiChatTurn[] = []
): Promise<ApiResult<AiChatResponse>> {
  await simulateLatency();
  return {
    data: { reply: `Mock Thread AI response to: "${prompt.trim()}"` },
    error: null,
  };
}

export async function streamAiPrompt({
  prompt,
  onChunk,
  onDone,
  signal,
}: {
  prompt: string;
  history?: AiChatTurn[];
  onChunk: (text: string) => void;
  onDone: () => void;
  onError: (err: ApiError) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const text = `Mock Thread AI response to: "${prompt.trim()}". Here is an explanation with math: $\\frac{3}{4}$.`;
  // Emit immediately in small chunks: mock mode should feel as fast as production.
  for (let i = 0; i < text.length; i += 12) {
    if (signal?.aborted) return;
    onChunk(text.slice(i, i + 12));
  }
  if (!signal?.aborted) onDone();
}

// ---------------------------------------------------------------------------
// Compile-time surface parity guard.
// If api.mock.ts is missing any export from api.ts, TypeScript will error here.
// ---------------------------------------------------------------------------
const _mockSurface = {
  mapError,
  newClientId,
  OFFLINE_MESSAGE_SYNCED_EVENT,
  flushQueuedMessages,
  searchUserByUsername,
  setUsername,
  getOrCreateDirectConversation,
  listConversations,
  loadMessages,
  sendMessage,
  markRead,
  markDelivered,
  editMessage,
  deleteMessage,
  consumeReadOnce,
  blockUser,
  unblockUser,
  reportContent,
  updateLastSeen,
  subscribeToUserMessages,
  signInWithGoogle,
  signOut,
  getCurrentUser,
  onAuthChange,
  updateDisplayName,
  listBlockedUsers,
  createGroup,
  addGroupMembers,
  removeGroupMember,
  renameGroup,
  leaveGroup,
  deleteGroup,
  listGroupMembers,
  searchUsersByPrefix,
  searchMessages,
  setTyping,
  updateGroupDescription,
  updateAvatarSeed,
  sendAiPrompt,
  streamAiPrompt,
  getMyInviteCode,
  regenerateInviteCode,
  resolveInvite,
  redeemInvite,
} satisfies typeof RealApi;

void _mockSurface;
