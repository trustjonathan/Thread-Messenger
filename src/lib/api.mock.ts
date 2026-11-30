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
  ForumPreview,
  ForumSummary,
  ForumCursor,
  ForumPost,
  ForumComment,
  ForumReport,
  Paginated,
  PreparedImageUpload,
  AuthorizedImagePath,
  SignedImageUrl,
  StorageUsage,
  VisibleAvatarAsset,
  ForumBannerImage,
} from '../types/api';
import { mapError, newClientId } from './api';
import type { ImageKind } from './imageStorageConfig';
import { IMAGE_STORAGE_CONFIG, imageExtensionForMimeType } from './imageStorageConfig';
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

interface MockForum {
  id: string;
  slug: string;
  name: string;
  description: string;
  createdAt: string;
  archivedAt: string | null;
  createdBy: string | null;
  bannerImageAssetId: string | null;
}

interface MockForumMember {
  forumId: string;
  userId: string;
  role: 'owner' | 'moderator' | 'member';
  joinedAt: string;
  bannedAt: string | null;
  leftAt: string | null;
}

interface MockForumPost {
  id: string;
  forumId: string;
  authorId: string;
  title: string;
  body: string;
  imageAssetId: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

interface MockForumComment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  imageAssetId: string | null;
  createdAt: string;
  deletedAt: string | null;
}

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
  forums: MockForum[];
  forumMembers: MockForumMember[];
  forumPosts: MockForumPost[];
  forumComments: MockForumComment[];
  forumReports: ForumReport[];
  platformAdmins: Set<string>;
  forumRateLimits: Map<string, number[]>;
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
  { id: '11111111-1111-1111-1111-111111111111', username: 'current_user', displayName: 'Current User', avatarSeed: 'moss' },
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
  forums: [
    { id: 'forum-development', slug: 'development', name: 'Development', description: 'Build and ship ideas together.', createdAt: new Date(Date.now() - 3600000 * 48).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
    { id: 'forum-coding', slug: 'coding', name: 'Coding', description: 'Talk code, tools, and debugging.', createdAt: new Date(Date.now() - 3600000 * 47).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
    { id: 'forum-cooking', slug: 'cooking', name: 'Cooking', description: 'Recipes, kitchen wins, and questions.', createdAt: new Date(Date.now() - 3600000 * 46).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
    { id: 'forum-studying', slug: 'studying', name: 'Studying', description: 'Study plans, focus, and notes.', createdAt: new Date(Date.now() - 3600000 * 45).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
    { id: 'forum-agriculture', slug: 'agriculture', name: 'Agriculture', description: 'Farming, crops, and land.', createdAt: new Date(Date.now() - 3600000 * 44).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
    { id: 'forum-kabale-university', slug: 'kabale-university', name: 'Kabale University', description: 'For the Kabale University community.', createdAt: new Date(Date.now() - 3600000 * 43).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
    { id: 'forum-thread-builders', slug: 'thread-builders', name: 'Thread Builders', description: 'People building Thread itself.', createdAt: new Date(Date.now() - 3600000 * 42).toISOString(), archivedAt: null, createdBy: null, bannerImageAssetId: null },
  ],
  forumMembers: [
    { forumId: 'forum-development', userId: mockUsers[0].id, role: 'moderator', joinedAt: new Date(Date.now() - 3600000 * 40).toISOString(), bannedAt: null, leftAt: null },
    { forumId: 'forum-development', userId: mockUsers[1].id, role: 'member', joinedAt: new Date(Date.now() - 3600000 * 39).toISOString(), bannedAt: null, leftAt: null },
    { forumId: 'forum-development', userId: mockUsers[2].id, role: 'member', joinedAt: new Date(Date.now() - 3600000 * 38).toISOString(), bannedAt: null, leftAt: new Date(Date.now() - 3600000 * 10).toISOString() },
    { forumId: 'forum-development', userId: mockUsers[3].id, role: 'member', joinedAt: new Date(Date.now() - 3600000 * 37).toISOString(), bannedAt: new Date(Date.now() - 3600000 * 11).toISOString(), leftAt: null },
  ],
  forumPosts: [
    { id: 'forum-post-alice', forumId: 'forum-development', authorId: mockUsers[1].id, title: 'Welcome', body: 'Share what you are building here.', imageAssetId: null, createdAt: new Date(Date.now() - 3600000 * 20).toISOString(), editedAt: null, deletedAt: null },
    { id: 'forum-post-current', forumId: 'forum-development', authorId: mockUsers[0].id, title: 'My first post', body: 'Testing the forums contract.', imageAssetId: null, createdAt: new Date(Date.now() - 3600000 * 19).toISOString(), editedAt: null, deletedAt: null },
    { id: 'forum-post-charlie', forumId: 'forum-development', authorId: mockUsers[3].id, title: 'Reverse block', body: 'Hidden because this author blocked the caller.', imageAssetId: null, createdAt: new Date(Date.now() - 3600000 * 17).toISOString(), editedAt: null, deletedAt: null },
  ],
  forumComments: [
    { id: 'forum-comment-alice', postId: 'forum-post-current', authorId: mockUsers[1].id, body: 'Looks good to me.', imageAssetId: null, createdAt: new Date(Date.now() - 3600000 * 18).toISOString(), deletedAt: null },
  ],
  forumReports: [],
  platformAdmins: new Set<string>([mockUsers[0].id]),
  forumRateLimits: new Map<string, number[]>(),
};

export async function searchUserByUsername(
  username: string
): Promise<ApiResult<UserProfilePreview | null>> {
  await simulateLatency();
  const clean = username.toLowerCase().trim();
  const match = mockStore.users.find((u) => u.username === clean);
  return { data: match ? visibleMockAvatarPreview(match) : null, error: null };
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
      otherUser: visibleMockAvatarPreview(c.otherUser),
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
  imageAssetId?: string | null;
}): Promise<ApiResult<Message>> {
  await simulateLatency();

  if (
    params.imageAssetId &&
    !isReadyChatMedia(params.imageAssetId, params.conversationId)
  ) {
    return {
      data: null,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid image attachment.' },
    };
  }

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
    imageAssetId: params.imageAssetId ?? null,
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
            avatarAssetId: null,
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
  return { data: results.map(visibleMockAvatarPreview), error: null };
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

  // Saving a preset (including Default) stops showing this user's uploaded photo.
  for (const asset of mockImageStore.assets.values()) {
    if (
      asset.kind === 'avatar' &&
      asset.ownerId === mockStore.currentUserId &&
      asset.status === 'ready'
    ) {
      asset.status = 'deleted';
    }
  }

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

/* -------------------------------------------------------------------------- */
/* Forums: seeded in-memory contract mirror of the hardened SQL RPCs.         */
/* -------------------------------------------------------------------------- */

const mockBlockedByOthers = new Set<string>([mockUsers[3].id]);
let mockForumSequence = 1;

function forumError(code: ApiError['code'], message: string): ApiResult<never> {
  return { data: null, error: { code, message } };
}

function mockRateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (mockStore.forumRateLimits.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= max) {
    mockStore.forumRateLimits.set(key, recent);
    return false;
  }
  recent.push(now);
  mockStore.forumRateLimits.set(key, recent);
  return true;
}

function isHiddenForumAuthor(authorId: string): boolean {
  return (
    authorId !== mockStore.currentUserId &&
    (mockStore.blocks.has(authorId) || mockBlockedByOthers.has(authorId))
  );
}

function activeMember(forumId: string, userId = mockStore.currentUserId): MockForumMember | undefined {
  return mockStore.forumMembers.find(
    (member) =>
      member.forumId === forumId &&
      member.userId === userId &&
      member.leftAt === null &&
      member.bannedAt === null
  );
}

function moderatorForumIds(): Set<string> {
  return new Set(
    mockStore.forumMembers
      .filter(
        (member) =>
          member.userId === mockStore.currentUserId &&
          member.leftAt === null &&
          member.bannedAt === null &&
          (member.role === 'owner' || member.role === 'moderator')
      )
      .map((member) => member.forumId)
  );
}

function isReadyForumImage(assetId: string, forumId: string): boolean {
  const asset = mockImageStore.assets.get(assetId);
  return Boolean(
    asset &&
      asset.ownerId === mockStore.currentUserId &&
      asset.kind === 'forumImage' &&
      asset.status === 'ready' &&
      asset.scopeId === forumId
  );
}

function isReadyChatMedia(assetId: string, conversationId: string): boolean {
  const asset = mockImageStore.assets.get(assetId);
  return Boolean(
    asset &&
      asset.ownerId === mockStore.currentUserId &&
      asset.kind === 'chatMedia' &&
      asset.status === 'ready' &&
      asset.scopeId === conversationId
  );
}

function forumPageLimit(limit?: number): number {
  return Math.min(Math.max(limit ?? 20, 1), 20);
}

function paginateForumRows<T>(
  rows: T[],
  limit: number,
  cursorOf: (item: T) => ForumCursor
): Paginated<T> {
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: hasMore && last ? cursorOf(last) : null, hasMore };
}

function sortByCreatedAtDesc<T extends { createdAt: string; id: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
  );
}

function withinCursor<T extends { createdAt: string; id: string }>(
  row: T,
  cursor?: ForumCursor
): boolean {
  if (!cursor) return true;
  return (
    row.createdAt < cursor.createdAt ||
    (row.createdAt === cursor.createdAt && row.id < cursor.id)
  );
}

function mapForumSummary(forum: MockForum): ForumSummary {
  return {
    id: forum.id,
    slug: forum.slug,
    name: forum.name,
    description: forum.description,
    createdAt: forum.createdAt,
    memberCount: mockStore.forumMembers.filter(
      (member) =>
        member.forumId === forum.id && member.leftAt === null && member.bannedAt === null
    ).length,
    isMember: Boolean(activeMember(forum.id)),
    canManageBanner: moderatorForumIds().has(forum.id),
    bannerImageAssetId: forum.bannerImageAssetId,
  };
}

function currentAvatarAssetIdFor(userId: string): string | null {
  const candidates = [...mockImageStore.assets.values()]
    .filter(
      (asset) =>
        asset.ownerId === userId &&
        asset.kind === 'avatar' &&
        asset.status === 'ready'
    )
    .sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt) ||
      b.id.localeCompare(a.id)
    );
  return candidates[0]?.id ?? null;
}

function visibleMockAvatarPreview(user: UserProfilePreview): UserProfilePreview {
  return {
    ...user,
    avatarAssetId: canViewMockAvatar(user.id) ? currentAvatarAssetIdFor(user.id) : null,
  };
}

function canViewMockAvatar(userId: string): boolean {
  if (userId === mockStore.currentUserId) return true;
  if (isHiddenForumAuthor(userId)) return false;
  const sharesConversation = mockStore.conversations.some(
    (conversation) => conversation.otherUser.id === userId
  );
  const sharesForum = mockStore.forumMembers.some(
    (member) =>
      member.userId === userId &&
      member.leftAt === null &&
      member.bannedAt === null &&
      mockStore.forumMembers.some(
        (own) =>
          own.forumId === member.forumId &&
          own.userId === mockStore.currentUserId &&
          own.leftAt === null &&
          own.bannedAt === null
      )
  );
  return sharesConversation || sharesForum;
}

function forumAuthorFields(authorId: string): Pick<
  ForumPost,
  | 'authorDisplayName'
  | 'authorUsername'
  | 'authorAvatarSeed'
  | 'authorAvatarAssetId'
> {
  const author = mockStore.users.find((user) => user.id === authorId);
  const assetId = currentAvatarAssetIdFor(authorId);
  return {
    authorDisplayName: author?.displayName ?? null,
    authorUsername: author?.username ?? null,
    authorAvatarSeed: author?.avatarSeed ?? null,
    authorAvatarAssetId:
      assetId && canViewMockAvatar(authorId) ? assetId : null,
  };
}

function mapForumPost(post: MockForumPost): ForumPost {
  return {
    id: post.id,
    forumId: post.forumId,
    authorId: post.authorId,
    ...forumAuthorFields(post.authorId),
    imageAssetId: post.imageAssetId,
    title: post.title,
    body: post.body,
    createdAt: post.createdAt,
    editedAt: post.editedAt,
    deletedAt: post.deletedAt,
    commentCount: mockStore.forumComments.filter(
      (comment) =>
        comment.postId === post.id &&
        comment.deletedAt === null &&
        !isHiddenForumAuthor(comment.authorId)
    ).length,
  };
}

function mapForumComment(comment: MockForumComment): ForumComment {
  return {
    id: comment.id,
    postId: comment.postId,
    authorId: comment.authorId,
    ...forumAuthorFields(comment.authorId),
    imageAssetId: comment.imageAssetId,
    body: comment.body,
    createdAt: comment.createdAt,
    deletedAt: comment.deletedAt,
  };
}

function findVisiblePost(postId: string): MockForumPost | undefined {
  const post = mockStore.forumPosts.find(
    (candidate) => candidate.id === postId && candidate.deletedAt === null
  );
  if (!post || isHiddenForumAuthor(post.authorId)) return undefined;
  const forum = mockStore.forums.find(
    (candidate) => candidate.id === post.forumId && candidate.archivedAt === null
  );
  return forum ? post : undefined;
}

export async function getForumPreview(slug: string): Promise<ApiResult<ForumPreview>> {
  if (!mockRateLimit(`forum_preview:${slug}`, 30, 10 * 60 * 1000)) {
    return forumError('RATE_LIMITED', 'Rate limit exceeded. Please wait before retrying.');
  }
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) {
    return forumError('FORUM_UNAVAILABLE', 'This forum is unavailable.');
  }
  const forum = mockStore.forums.find(
    (candidate) => candidate.slug === slug && candidate.archivedAt === null
  );
  if (!forum) return forumError('FORUM_UNAVAILABLE', 'This forum is unavailable.');
  const summary = mapForumSummary(forum);
  return {
    data: {
      name: summary.name,
      slug: summary.slug,
      description: summary.description,
      memberCount: summary.memberCount,
    },
    error: null,
  };
}

export async function getForumBannerImage(
  slug: string
): Promise<ApiResult<ForumBannerImage>> {
  const forum = mockStore.forums.find(
    (candidate) => candidate.slug === slug && candidate.archivedAt === null
  );
  return {
    data: { assetId: forum?.bannerImageAssetId ?? null },
    error: null,
  };
}

export async function setForumBanner(
  forumId: string,
  imageAssetId: string | null
): Promise<ApiResult<void>> {
  const forum = mockStore.forums.find(
    (candidate) => candidate.id === forumId && candidate.archivedAt === null
  );
  if (!forum || !moderatorForumIds().has(forumId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  if (imageAssetId) {
    const asset = mockImageStore.assets.get(imageAssetId);
    if (
      !asset ||
      asset.ownerId !== mockStore.currentUserId ||
      asset.kind !== 'forumImage' ||
      asset.status !== 'ready' ||
      asset.scopeId !== forumId
    ) {
      return forumError('VALIDATION_ERROR', 'Invalid input provided.');
    }
  }
  forum.bannerImageAssetId = imageAssetId;
  return { data: undefined, error: null };
}

export async function listForums(
  params: { cursor?: ForumCursor; limit?: number } = {}
): Promise<ApiResult<Paginated<ForumSummary>>> {
  const limit = forumPageLimit(params.limit);
  const rows = sortByCreatedAtDesc(
    mockStore.forums.filter(
      (forum) => forum.archivedAt === null && withinCursor(forum, params.cursor)
    )
  )
    .map(mapForumSummary)
    .slice(0, limit + 1);
  return {
    data: paginateForumRows(rows, limit, (item) => ({
      createdAt: item.createdAt,
      id: item.id,
    })),
    error: null,
  };
}

export async function getForum(slug: string): Promise<ApiResult<ForumSummary>> {
  const forum = mockStore.forums.find(
    (candidate) => candidate.slug === slug && candidate.archivedAt === null
  );
  if (!forum) return forumError('FORUM_UNAVAILABLE', 'This forum is unavailable.');
  return { data: mapForumSummary(forum), error: null };
}

export async function createForum(params: {
  slug: string;
  name: string;
  description: string;
}): Promise<ApiResult<string>> {
  if (!mockStore.platformAdmins.has(mockStore.currentUserId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  if (!mockRateLimit('forum_create', 20, 60 * 60 * 1000)) {
    return forumError('RATE_LIMITED', 'Rate limit exceeded. Please wait before retrying.');
  }
  if (
    !/^[a-z0-9-]{3,40}$/.test(params.slug) ||
    params.name.trim().length < 1 ||
    params.name.trim().length > 120 ||
    params.description.trim().length < 1 ||
    params.description.trim().length > 280 ||
    mockStore.forums.some((forum) => forum.slug === params.slug)
  ) {
    return forumError('VALIDATION_ERROR', 'Invalid input provided.');
  }
  const id = `forum-${params.slug}`;
  mockStore.forums.push({
    id,
    slug: params.slug,
    name: params.name.trim(),
    description: params.description.trim(),
    createdAt: new Date().toISOString(),
    archivedAt: null,
    createdBy: mockStore.currentUserId,
    bannerImageAssetId: null,
  });
  mockStore.forumMembers.push({
    forumId: id,
    userId: mockStore.currentUserId,
    role: 'owner',
    joinedAt: new Date().toISOString(),
    bannedAt: null,
    leftAt: null,
  });
  return { data: id, error: null };
}

export async function archiveForum(forumId: string): Promise<ApiResult<void>> {
  if (!mockStore.platformAdmins.has(mockStore.currentUserId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  const forum = mockStore.forums.find(
    (candidate) => candidate.id === forumId && candidate.archivedAt === null
  );
  if (!forum) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  forum.archivedAt = new Date().toISOString();
  return { data: undefined, error: null };
}

export async function promoteForumModerator(
  forumId: string,
  userId: string
): Promise<ApiResult<void>> {
  if (!mockStore.platformAdmins.has(mockStore.currentUserId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  const member = mockStore.forumMembers.find(
    (candidate) =>
      candidate.forumId === forumId &&
      candidate.userId === userId &&
      candidate.leftAt === null &&
      candidate.bannedAt === null &&
      candidate.role !== 'owner'
  );
  if (!member) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  member.role = 'moderator';
  return { data: undefined, error: null };
}

export async function joinForum(forumId: string): Promise<ApiResult<void>> {
  const forum = mockStore.forums.find(
    (candidate) => candidate.id === forumId && candidate.archivedAt === null
  );
  if (!forum) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  const member = mockStore.forumMembers.find(
    (candidate) => candidate.forumId === forumId && candidate.userId === mockStore.currentUserId
  );
  if (member?.bannedAt) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  if (member && member.leftAt === null) return { data: undefined, error: null };
  if (member) {
    member.leftAt = null;
    member.role = 'member';
    return { data: undefined, error: null };
  }
  mockStore.forumMembers.push({
    forumId,
    userId: mockStore.currentUserId,
    role: 'member',
    joinedAt: new Date().toISOString(),
    bannedAt: null,
    leftAt: null,
  });
  return { data: undefined, error: null };
}

export async function leaveForum(forumId: string): Promise<ApiResult<void>> {
  const member = mockStore.forumMembers.find(
    (candidate) =>
      candidate.forumId === forumId &&
      candidate.userId === mockStore.currentUserId &&
      candidate.leftAt === null &&
      candidate.role !== 'owner'
  );
  if (!member) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  member.leftAt = new Date().toISOString();
  return { data: undefined, error: null };
}

export async function listPosts(
  params: { forumId: string; cursor?: ForumCursor; limit?: number }
): Promise<ApiResult<Paginated<ForumPost>>> {
  const limit = forumPageLimit(params.limit);
  const forum = mockStore.forums.find(
    (candidate) => candidate.id === params.forumId && candidate.archivedAt === null
  );
  if (!forum) return forumError('FORUM_UNAVAILABLE', 'This forum is unavailable.');
  const rows = sortByCreatedAtDesc(
    mockStore.forumPosts.filter(
      (post) =>
        post.forumId === params.forumId &&
        post.deletedAt === null &&
        !isHiddenForumAuthor(post.authorId) &&
        withinCursor(post, params.cursor)
    )
  )
    .map(mapForumPost)
    .slice(0, limit + 1);
  return {
    data: paginateForumRows(rows, limit, (item) => ({
      createdAt: item.createdAt,
      id: item.id,
    })),
    error: null,
  };
}

export async function getPost(postId: string): Promise<ApiResult<ForumPost>> {
  const post = findVisiblePost(postId);
  if (!post) return forumError('NOT_FOUND', 'The requested item could not be found.');
  return { data: mapForumPost(post), error: null };
}

export async function createPost(params: {
  forumId: string;
  title: string;
  body: string;
  imageAssetId?: string;
}): Promise<ApiResult<ForumPost>> {
  if (
    !mockRateLimit(
      `forum_post:${mockStore.currentUserId}:${params.forumId}`,
      5,
      60 * 60 * 1000
    )
  ) {
    return forumError('RATE_LIMITED', 'Rate limit exceeded. Please wait before retrying.');
  }
  if (
    params.title.trim().length < 1 ||
    params.title.trim().length > 120 ||
    params.body.trim().length < 1 ||
    params.body.trim().length > 2000
  ) {
    return forumError('VALIDATION_ERROR', 'Invalid input provided.');
  }
  const forum = mockStore.forums.find(
    (candidate) => candidate.id === params.forumId && candidate.archivedAt === null
  );
  if (!forum || !activeMember(params.forumId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  if (params.imageAssetId && !isReadyForumImage(params.imageAssetId, params.forumId)) {
    return forumError('VALIDATION_ERROR', 'Invalid input provided.');
  }
  const post: MockForumPost = {
    id: `forum-post-${mockForumSequence++}`,
    forumId: params.forumId,
    authorId: mockStore.currentUserId,
    title: params.title.trim(),
    body: params.body.trim(),
    imageAssetId: params.imageAssetId ?? null,
    createdAt: new Date().toISOString(),
    editedAt: null,
    deletedAt: null,
  };
  mockStore.forumPosts.push(post);
  return { data: mapForumPost(post), error: null };
}

export async function listComments(
  params: { postId: string; cursor?: ForumCursor; limit?: number }
): Promise<ApiResult<Paginated<ForumComment>>> {
  const limit = forumPageLimit(params.limit);
  if (!findVisiblePost(params.postId)) {
    return forumError('NOT_FOUND', 'The requested item could not be found.');
  }
  const rows = sortByCreatedAtDesc(
    mockStore.forumComments.filter(
      (comment) =>
        comment.postId === params.postId &&
        comment.deletedAt === null &&
        !isHiddenForumAuthor(comment.authorId) &&
        withinCursor(comment, params.cursor)
    )
  )
    .map(mapForumComment)
    .slice(0, limit + 1);
  return {
    data: paginateForumRows(rows, limit, (item) => ({
      createdAt: item.createdAt,
      id: item.id,
    })),
    error: null,
  };
}

export async function createComment(params: {
  postId: string;
  body: string;
  imageAssetId?: string;
}): Promise<ApiResult<ForumComment>> {
  if (!mockRateLimit(`forum_comment:${mockStore.currentUserId}`, 30, 60 * 60 * 1000)) {
    return forumError('RATE_LIMITED', 'Rate limit exceeded. Please wait before retrying.');
  }
  if (params.body.trim().length < 1 || params.body.trim().length > 1000) {
    return forumError('VALIDATION_ERROR', 'Invalid input provided.');
  }
  const post = findVisiblePost(params.postId);
  if (!post || !activeMember(post.forumId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  if (params.imageAssetId && !isReadyForumImage(params.imageAssetId, post.forumId)) {
    return forumError('VALIDATION_ERROR', 'Invalid input provided.');
  }
  const comment: MockForumComment = {
    id: `forum-comment-${mockForumSequence++}`,
    postId: params.postId,
    authorId: mockStore.currentUserId,
    body: params.body.trim(),
    imageAssetId: params.imageAssetId ?? null,
    createdAt: new Date().toISOString(),
    deletedAt: null,
  };
  mockStore.forumComments.push(comment);
  return { data: mapForumComment(comment), error: null };
}

export async function deletePost(postId: string): Promise<ApiResult<void>> {
  const post = mockStore.forumPosts.find(
    (candidate) => candidate.id === postId && candidate.deletedAt === null
  );
  if (!post) return forumError('NOT_FOUND', 'The requested item could not be found.');
  const allowed =
    post.authorId === mockStore.currentUserId ||
    moderatorForumIds().has(post.forumId) ||
    mockStore.platformAdmins.has(mockStore.currentUserId);
  if (!allowed) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  post.deletedAt = new Date().toISOString();
  return { data: undefined, error: null };
}

export async function deleteComment(commentId: string): Promise<ApiResult<void>> {
  const comment = mockStore.forumComments.find(
    (candidate) => candidate.id === commentId && candidate.deletedAt === null
  );
  if (!comment) return forumError('NOT_FOUND', 'The requested item could not be found.');
  const post = mockStore.forumPosts.find((candidate) => candidate.id === comment.postId);
  if (!post) return forumError('NOT_FOUND', 'The requested item could not be found.');
  const allowed =
    comment.authorId === mockStore.currentUserId ||
    moderatorForumIds().has(post.forumId) ||
    mockStore.platformAdmins.has(mockStore.currentUserId);
  if (!allowed) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  comment.deletedAt = new Date().toISOString();
  return { data: undefined, error: null };
}

export async function reportForumContent(params: {
  kind: 'post' | 'comment';
  targetId: string;
  forumId: string;
  reason: string;
}): Promise<ApiResult<string>> {
  if (!mockRateLimit(`forum_report:${mockStore.currentUserId}`, 10, 60 * 60 * 1000)) {
    return forumError('RATE_LIMITED', 'Rate limit exceeded. Please wait before retrying.');
  }
  if (!activeMember(params.forumId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  let snapshot: string | undefined;
  let authorId: string | undefined;
  if (params.kind === 'post') {
    const post = mockStore.forumPosts.find(
      (candidate) =>
        candidate.id === params.targetId &&
        candidate.forumId === params.forumId &&
        candidate.deletedAt === null
    );
    snapshot = post?.body;
    authorId = post?.authorId;
  } else {
    const comment = mockStore.forumComments.find(
      (candidate) => candidate.id === params.targetId && candidate.deletedAt === null
    );
    const post = mockStore.forumPosts.find((candidate) => candidate.id === comment?.postId);
    if (post?.forumId === params.forumId && post.deletedAt === null) {
      snapshot = comment?.body;
      authorId = comment?.authorId;
    }
  }
  if (!snapshot || !authorId || isHiddenForumAuthor(authorId)) {
    return forumError('NOT_FOUND', 'The requested item could not be found.');
  }
  const report: ForumReport = {
    id: `forum-report-${mockForumSequence++}`,
    kind: params.kind,
    targetId: params.targetId,
    forumId: params.forumId,
    textSnapshot: snapshot,
    authorIdSnapshot: authorId,
    reason: params.reason,
    status: 'open',
    createdAt: new Date().toISOString(),
    reviewedBy: null,
    reviewedAt: null,
  };
  mockStore.forumReports.push(report);
  return { data: report.id, error: null };
}

export async function resolveReport(
  reportId: string,
  status: 'actioned' | 'dismissed'
): Promise<ApiResult<void>> {
  const report = mockStore.forumReports.find(
    (candidate) => candidate.id === reportId && candidate.status === 'open'
  );
  if (!report) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  const allowed =
    mockStore.platformAdmins.has(mockStore.currentUserId) ||
    moderatorForumIds().has(report.forumId);
  if (!allowed) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  report.status = status;
  report.reviewedBy = mockStore.currentUserId;
  report.reviewedAt = new Date().toISOString();
  return { data: undefined, error: null };
}

export async function banForumMember(
  forumId: string,
  userId: string
): Promise<ApiResult<void>> {
  if (!moderatorForumIds().has(forumId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  if (
    userId === mockStore.currentUserId ||
    mockStore.platformAdmins.has(userId)
  ) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  const member = mockStore.forumMembers.find(
    (candidate) =>
      candidate.forumId === forumId &&
      candidate.userId === userId &&
      candidate.role !== 'owner' &&
      candidate.bannedAt === null
  );
  if (!member) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  member.bannedAt = new Date().toISOString();
  return { data: undefined, error: null };
}

export async function unbanForumMember(
  forumId: string,
  userId: string
): Promise<ApiResult<void>> {
  if (!moderatorForumIds().has(forumId)) {
    return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  }
  const member = mockStore.forumMembers.find(
    (candidate) =>
      candidate.forumId === forumId &&
      candidate.userId === userId &&
      candidate.bannedAt !== null
  );
  if (!member) return forumError('OPERATION_FAILED', 'The requested operation could not be completed.');
  member.bannedAt = null;
  return { data: undefined, error: null };
}

// ---------------------------------------------------------------------------
// Storage foundation: in-memory mirror of the backend contract.
// ---------------------------------------------------------------------------
interface MockImageAsset {
  id: string;
  bucket: PreparedImageUpload['bucket'];
  kind: ImageKind;
  ownerId: string;
  scopeId?: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  status: 'pending' | 'ready' | 'quarantined' | 'deleted';
  createdAt: string;
  dataUrl?: string;
}

const mockImageStore = {
  assets: new Map<string, MockImageAsset>(),
  opened: new Set<string>(),
  reports: new Map<string, { assetId: string; reason: string }>(),
  counters: new Map<string, number>(),
};

function mockStorageError(code: 'OPERATION_FAILED' | 'VALIDATION_ERROR' | 'RATE_LIMITED'): ApiError {
  const messages: Record<typeof code, string> = {
    OPERATION_FAILED: 'The requested operation could not be completed.',
    VALIDATION_ERROR: 'Invalid input provided.',
    RATE_LIMITED: 'Rate limit exceeded. Please wait before retrying.',
  };
  return { code, message: messages[code] };
}

function imageMockRateLimit(key: string, max: number): boolean {
  const count = (mockImageStore.counters.get(key) ?? 0) + 1;
  mockImageStore.counters.set(key, count);
  return count <= max;
}

export async function prepareImageUpload(params: {
  bucket: PreparedImageUpload['bucket'];
  mimeType: string;
  sizeBytes: number;
  scopeId?: string;
}): Promise<ApiResult<PreparedImageUpload>> {
  if (!IMAGE_STORAGE_CONFIG.imagesEnabled) {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  const kind: ImageKind =
    params.bucket === 'avatars'
      ? 'avatar'
      : params.bucket === 'forum-images'
        ? 'forumImage'
        : 'chatMedia';
  if (
    !IMAGE_STORAGE_CONFIG.allowedMimeTypes.includes(params.mimeType as never) ||
    params.sizeBytes <= 0 ||
    params.sizeBytes > IMAGE_STORAGE_CONFIG.allowedBytes[kind] ||
    (kind === 'avatar' && params.scopeId) ||
    (kind !== 'avatar' && !params.scopeId)
  ) {
    return { data: null, error: mockStorageError('VALIDATION_ERROR') };
  }
  const limit = IMAGE_STORAGE_CONFIG.rateLimits[kind];
  if (!imageMockRateLimit(`upload:${kind}:${mockStore.currentUserId}`, limit.max)) {
    return { data: null, error: mockStorageError('RATE_LIMITED') };
  }

  const id = newClientId();
  const asset: MockImageAsset = {
    id,
    bucket: params.bucket,
    kind,
    ownerId: mockStore.currentUserId,
    scopeId: params.scopeId,
    path: `${mockStore.currentUserId}/${id}.${imageExtensionForMimeType(params.mimeType as never)}`,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  mockImageStore.assets.set(id, asset);
  return { data: { assetId: id, bucket: asset.bucket, path: asset.path }, error: null };
}

export async function finalizeImageUpload(assetId: string): Promise<ApiResult<void>> {
  const asset = mockImageStore.assets.get(assetId);
  if (!asset || asset.ownerId !== mockStore.currentUserId || asset.status !== 'pending') {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  asset.status = 'ready';
  return { data: undefined, error: null };
}

export async function replaceAvatar(assetId: string): Promise<ApiResult<void>> {
  const asset = mockImageStore.assets.get(assetId);
  if (
    !asset ||
    asset.kind !== 'avatar' ||
    asset.status !== 'ready' ||
    asset.ownerId !== mockStore.currentUserId
  ) {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  for (const [id, previous] of mockImageStore.assets) {
    if (
      id !== assetId &&
      previous.kind === 'avatar' &&
      previous.ownerId === mockStore.currentUserId &&
      previous.status === 'ready'
    ) {
      previous.status = 'deleted';
    }
  }
  return { data: undefined, error: null };
}

export async function removeAvatar(): Promise<ApiResult<void>> {
  for (const asset of mockImageStore.assets.values()) {
    if (
      asset.kind === 'avatar' &&
      asset.ownerId === mockStore.currentUserId &&
      asset.status === 'ready'
    ) {
      asset.status = 'deleted';
    }
  }
  return { data: undefined, error: null };
}

export async function getAuthorizedImagePaths(assetIds: string[]): Promise<ApiResult<AuthorizedImagePath[]>> {
  const paths: AuthorizedImagePath[] = [];
  for (const id of assetIds) {
    const asset = mockImageStore.assets.get(id);
    if (!asset || asset.status !== 'ready') continue;
    if (asset.kind === 'avatar' && !canViewMockAvatar(asset.ownerId)) continue;
    paths.push({
      id: asset.id,
      bucket: asset.bucket,
      path: asset.path,
      expiresIn: IMAGE_STORAGE_CONFIG.signedUrlTtlSeconds,
    });
  }
  return { data: paths, error: null };
}

export async function getSignedImageUrls(assetIds: string[]): Promise<ApiResult<SignedImageUrl[]>> {
  const authorized = await getAuthorizedImagePaths(assetIds);
  if (authorized.error) return { data: null, error: authorized.error };
  const expiresAt = new Date(Date.now() + IMAGE_STORAGE_CONFIG.signedUrlTtlSeconds * 1000);
  return {
    data: authorized.data.map((item) => ({
      id: item.id,
      url: `mock-signed://${item.bucket}/${item.path}?expires=${expiresAt.getTime()}`,
      expiresAt: expiresAt.toISOString(),
    })),
    error: null,
  };
}

async function readMockFile(file: File): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read the image.'));
      reader.readAsDataURL(file);
    });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${file.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

export async function uploadImageObject(params: {
  prepared: PreparedImageUpload;
  file: File;
}): Promise<ApiResult<void>> {
  const asset = mockImageStore.assets.get(params.prepared.assetId);
  if (
    !asset ||
    asset.bucket !== params.prepared.bucket ||
    asset.path !== params.prepared.path ||
    asset.ownerId !== mockStore.currentUserId ||
    asset.status !== 'pending'
  ) {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  try {
    asset.dataUrl = await readMockFile(params.file);
    return { data: undefined, error: null };
  } catch {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
}

function renderableMockUrls(
  assetIds: string[],
  filter: (asset: MockImageAsset) => boolean
): Promise<ApiResult<SignedImageUrl[]>> {
  const expiresAt = new Date(Date.now() + IMAGE_STORAGE_CONFIG.signedUrlTtlSeconds * 1000);
  const urls: SignedImageUrl[] = [];
  for (const id of assetIds) {
    const asset = mockImageStore.assets.get(id);
    if (asset?.dataUrl && asset.status === 'ready' && filter(asset)) {
      urls.push({ id, url: asset.dataUrl, expiresAt: expiresAt.toISOString() });
    }
  }
  return Promise.resolve({ data: urls, error: null });
}

export function getImagePreviewUrls(
  assetIds: string[]
): Promise<ApiResult<SignedImageUrl[]>> {
  return renderableMockUrls(assetIds, () => true);
}

export function getPublicForumBannerUrls(
  assetIds: string[]
): Promise<ApiResult<SignedImageUrl[]>> {
  return renderableMockUrls(assetIds, (asset) => {
    if (asset.kind !== 'forumImage') return false;
    return mockStore.forums.some(
      (forum) =>
        forum.bannerImageAssetId === asset.id &&
        forum.archivedAt === null
    );
  });
}

export async function getMyAvatarAsset(): Promise<ApiResult<string | null>> {
  return { data: currentAvatarAssetIdFor(mockStore.currentUserId), error: null };
}

export async function getVisibleAvatarAssets(
  userIds: string[]
): Promise<ApiResult<VisibleAvatarAsset[]>> {
  const data: VisibleAvatarAsset[] = [];
  for (const userId of userIds) {
    if (!canViewMockAvatar(userId)) continue;
    const assetId = currentAvatarAssetIdFor(userId);
    if (assetId) data.push({ userId, assetId });
  }
  return { data, error: null };
}

export async function markImageOpened(assetId: string): Promise<ApiResult<boolean>> {
  const asset = mockImageStore.assets.get(assetId);
  if (!asset || asset.kind !== 'chatMedia' || asset.status !== 'ready') {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  mockImageStore.opened.add(assetId);
  return { data: false, error: null };
}

export async function reportImage(params: {
  assetId: string;
  reason: string;
}): Promise<ApiResult<string>> {
  const asset = mockImageStore.assets.get(params.assetId);
  if (!asset || asset.status !== 'ready' || !params.reason.trim()) {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  const limit = IMAGE_STORAGE_CONFIG.rateLimits.report;
  if (!imageMockRateLimit(`report:${mockStore.currentUserId}`, limit.max)) {
    return { data: null, error: mockStorageError('RATE_LIMITED') };
  }
  const id = newClientId();
  mockImageStore.reports.set(id, { assetId: params.assetId, reason: params.reason });
  return { data: id, error: null };
}

export async function getStorageUsage(): Promise<ApiResult<StorageUsage>> {
  if (!mockStore.platformAdmins.has(mockStore.currentUserId)) {
    return { data: null, error: mockStorageError('OPERATION_FAILED') };
  }
  const limitBytes = IMAGE_STORAGE_CONFIG.budget.limitBytes;
  return {
    data: {
      totalBytes: 0,
      byBucket: { avatars: 0, 'forum-images': 0, 'chat-media': 0 },
      limitBytes,
      refusalBytes: Math.floor(limitBytes * IMAGE_STORAGE_CONFIG.budget.refuseNewUploadsAboveRatio),
      imagesEnabled: IMAGE_STORAGE_CONFIG.imagesEnabled,
      canAcceptUpload: IMAGE_STORAGE_CONFIG.imagesEnabled,
      metadataSource: "storage.objects.metadata->>'size'",
    },
    error: null,
  };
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
  getForumPreview,
  getForumBannerImage,
  setForumBanner,
  listForums,
  getForum,
  createForum,
  archiveForum,
  promoteForumModerator,
  joinForum,
  leaveForum,
  listPosts,
  getPost,
  createPost,
  listComments,
  createComment,
  deletePost,
  deleteComment,
  reportForumContent,
  resolveReport,
  banForumMember,
  unbanForumMember,
  prepareImageUpload,
  uploadImageObject,
  finalizeImageUpload,
  replaceAvatar,
  removeAvatar,
  getAuthorizedImagePaths,
  getSignedImageUrls,
  getImagePreviewUrls,
  getPublicForumBannerUrls,
  getMyAvatarAsset,
  getVisibleAvatarAssets,
  markImageOpened,
  reportImage,
  getStorageUsage,
} satisfies typeof RealApi;

void _mockSurface;
