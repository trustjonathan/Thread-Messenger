import type { RealtimeChannel, SupabaseClient, User } from '@supabase/supabase-js';
import { supabase as defaultClient } from './supabaseClient';
import type { Database, Json } from '../types/database';
import {
  cacheConversations,
  cacheMessages,
  cacheProfile,
  completeQueuedMessage,
  deleteCachedMessages,
  failQueuedMessage,
  getCachedConversations,
  getCachedMessages,
  getCachedProfile,
  getQueuedMessages,
  patchCachedMessage,
  queueMessage,
} from './offlineCache';
import type {
  ApiError,
  ApiResult,
  BlockedUser,
  ConversationSummary,
  CurrentUser,
  GroupMember,
  Message,
  MessageCursor,
  PaginatedMessages,
  UserProfilePreview,
  AiChatTurn,
  AiChatResponse,
  ResolvedInvite,
  ForumPreview,
  ForumSummary,
  ForumCursor,
  ForumPost,
  ForumComment,
  Paginated,
  PreparedImageUpload,
  AuthorizedImagePath,
  SignedImageUrl,
  StorageUsage,
  VisibleAvatarAsset,
  ForumBannerImage,
} from '../types/api';

/** A conversation member's receipt timestamps, delivered over realtime. */
export interface ConversationReceipt {
  conversationId: string;
  userId: string;
  lastReadAt: string | null;
  lastDeliveredAt: string | null;
}

/** Minimum information needed to remove a deleted message locally. */
export interface MessageDeleteInfo {
  id: string;
  clientId?: string;
  conversationId?: string;
}

/** Optional lifecycle listeners accepted by subscribeToUserMessages. */
/** A public profile change delivered over realtime. */
export interface ProfileUpdate {
  userId: string;
  avatarSeed: string | null;
  displayName: string | null;
  username: string | null;
}

export interface MessageSubscriptionHandlers {
  onResync?: () => void;
  onUpdate?: (message: Message) => void;
  onDelete?: (message: MessageDeleteInfo) => void;
  onReceipt?: (receipt: ConversationReceipt) => void;
  onProfileUpdate?: (profile: ProfileUpdate) => void;
}

export const OFFLINE_MESSAGE_SYNCED_EVENT = 'thread:offline-message-synced';

async function getLocalSessionUser(client: SupabaseClient<Database>): Promise<User | null> {
  try {
    if (!client.auth || typeof client.auth.getSession !== 'function') return null;
    const { data, error } = await client.auth.getSession();
    if (error) {
      console.warn('[api] Unable to read the locally stored auth session.', error);
    }
    return data.session?.user ?? null;
  } catch (error) {
    console.warn('[api] Unable to read the locally stored auth session.', error);
    return null;
  }
}

function logOfflineCacheError(operation: string, error: unknown): void {
  console.error(`[api] Failed to ${operation} in local chat storage.`, error);
}

async function getCachedConversationsAfterNetworkFailure(
  client: SupabaseClient<Database>,
  error: unknown
): Promise<ApiResult<ConversationSummary[]>> {
  const mappedError = mapError(error);
  if (mappedError.code !== 'NETWORK_ERROR') return { data: null, error: mappedError };

  const user = await getLocalSessionUser(client);
  if (!user) return { data: null, error: mappedError };
  try {
    return { data: await getCachedConversations(user.id), error: null };
  } catch (cacheError) {
    return { data: null, error: mapError(cacheError) };
  }
}

async function getCachedMessagesAfterNetworkFailure(
  client: SupabaseClient<Database>,
  conversationId: string,
  cursor: MessageCursor | undefined,
  limit: number,
  error: unknown
): Promise<ApiResult<PaginatedMessages>> {
  const mappedError = mapError(error);
  if (mappedError.code !== 'NETWORK_ERROR') return { data: null, error: mappedError };

  const user = await getLocalSessionUser(client);
  if (!user) return { data: null, error: mappedError };
  try {
    return {
      data: await getCachedMessages(user.id, conversationId, cursor, limit),
      error: null,
    };
  } catch (cacheError) {
    return { data: null, error: mapError(cacheError) };
  }
}

function notifyOfflineMessageSynced(message: Message): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<Message>(OFFLINE_MESSAGE_SYNCED_EVENT, { detail: message }));
  }
}

/**
 * Maps raw PostgREST / Supabase / network errors to strict typed ApiErrors.
 * Raw database and system internals are never leaked in error messages.
 */
export function mapError(err: unknown): ApiError {
  if (!err) {
    return { code: 'UNKNOWN_ERROR', message: 'An unknown error occurred.' };
  }

  // Handle network / fetch failures
  if (err instanceof TypeError && err.message.toLowerCase().includes('fetch')) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Network connection failed. Please check your internet connection.',
      details: err,
    };
  }

  const e = err as { code?: string; message?: string; details?: unknown; hint?: string };
  const msg = e.message || '';
  const codeStr = e.code || '';

  if (codeStr === '28000' || msg.includes('UNAUTHENTICATED')) {
    return {
      code: 'UNAUTHENTICATED',
      message: 'You must be signed in to perform this action.',
      details: err,
    };
  }
  if (msg.includes('OPERATION_FAILED')) {
    return {
      code: 'OPERATION_FAILED',
      message: 'The requested operation could not be completed.',
      details: err,
    };
  }
  if (msg.includes('FORUM_UNAVAILABLE')) {
    return {
      code: 'FORUM_UNAVAILABLE',
      message: 'This forum is unavailable.',
      details: err,
    };
  }
  if (msg.includes('NOT_FOUND')) {
    return {
      code: 'NOT_FOUND',
      message: 'The requested item could not be found.',
      details: err,
    };
  }
  if (msg.includes('GROUP_FULL')) {
    return {
      code: 'GROUP_FULL',
      message: 'This group is full (max 20 members).',
      details: err,
    };
  }
  if (msg.includes('NOT_ALLOWED')) {
    return {
      code: 'NOT_ALLOWED',
      message: 'Only the group creator can add members.',
      details: err,
    };
  }
  if (msg.includes('INVALID_INVITE')) {
    return {
      code: 'INVALID_INVITE',
      message: 'This invite link is invalid or has expired.',
      details: err,
    };
  }
  if (msg.includes('RATE_LIMITED')) {
    return {
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Please wait before retrying.',
      details: err,
    };
  }
  if (msg.includes('VALIDATION_ERROR')) {
    return {
      code: 'VALIDATION_ERROR',
      message: 'Invalid input provided.',
      details: err,
    };
  }
  if (msg.includes('USERNAME_TAKEN')) {
    return {
      code: 'USERNAME_TAKEN',
      message: 'This username is already taken.',
      details: err,
    };
  }
  if (msg.includes('USERNAME_ALREADY_SET')) {
    return {
      code: 'USERNAME_ALREADY_SET',
      message: 'Username has already been chosen and cannot be changed.',
      details: err,
    };
  }
  if (msg.includes('USERNAME_RESERVED')) {
    return {
      code: 'USERNAME_RESERVED',
      message: 'This username is reserved and cannot be chosen.',
      details: err,
    };
  }
  if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('failed to fetch')) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Network connection failed.',
      details: err,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred.',
    details: err,
  };
}

/**
 * Generates an idempotent client UUID for message delivery tracking.
 */
export function newClientId(): string {
  return crypto.randomUUID();
}

/**
 * Searches for a user by exact lowercase username.
 */
export async function searchUserByUsername(
  username: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<UserProfilePreview | null>> {
  try {
    const { data, error } = await client.rpc('search_user_by_username', {
      p_username: username,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    if (!data || data.length === 0) {
      return { data: null, error: null };
    }

    const first = data[0];
    return {
      data: {
        id: first.id,
        username: first.username,
        displayName: first.display_name,
        avatarSeed: first.avatar_seed,
        avatarAssetId: first.avatar_asset_id ?? null,
      },
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Sets the username for the authenticated user once.
 */
export async function setUsername(
  username: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('set_username', {
      p_username: username,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    emitAuthChange(client);
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Gets or atomically creates the canonical direct conversation with another user.
 */
export async function getOrCreateDirectConversation(
  otherUserId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('get_or_create_direct_conversation', {
      p_other_user_id: otherUserId,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Lists all conversations for the authenticated user with preview and unread counts.
 */
export async function listConversations(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ConversationSummary[]>> {
  try {
    const { data, error } = await client.rpc('list_conversations');

    if (error) {
      return getCachedConversationsAfterNetworkFailure(client, error);
    }

    const summaries: ConversationSummary[] = (data || []).map((row) => ({
      conversationId: row.conversation_id,
      createdAt: row.created_at,
      kind: row.kind === 'group' ? 'group' : 'direct',
      title: row.title ?? null,
      description: row.description ?? null,
      createdBy: row.created_by ?? null,
      otherUser: row.other_user_id
        ? {
            id: row.other_user_id,
            username: row.other_username ?? '',
            displayName: row.other_display_name ?? '',
            avatarSeed: row.other_avatar_seed ?? null,
            avatarAssetId: row.other_avatar_asset_id ?? null,
          }
        : null,
      memberCount: Number(row.member_count ?? 0),
      lastMessage: row.last_message_id
        ? {
            id: row.last_message_id,
            body: row.last_message_body,
            senderId: row.last_message_sender_id,
            createdAt: row.last_message_created_at,
          }
        : null,
      unreadCount: Number(row.unread_count),
      lastDeliveredAt: row.other_last_delivered_at ?? null,
      lastReadAt: row.other_last_read_at ?? null,
    }));

    const user = await getLocalSessionUser(client);
    if (user) {
      try {
        await cacheConversations(user.id, summaries);
      } catch (cacheError) {
        logOfflineCacheError('cache conversations', cacheError);
      }
    }

    return { data: summaries, error: null };
  } catch (err) {
    return getCachedConversationsAfterNetworkFailure(client, err);
  }
}

/**
 * Loads messages for a conversation using keyset cursor pagination (created_at, id) descending.
 * Limit is clamped between 1 and 50 (default 30).
 */
export async function loadMessages(
  params: {
    conversationId: string;
    cursor?: MessageCursor;
    limit?: number;
  },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<PaginatedMessages>> {
  const pageSize = Math.min(Math.max(params.limit ?? 30, 1), 50);
  try {
    let query = client
      .from('messages')
      .select('id, conversation_id, sender_id, client_id, body, created_at, edited_at, is_read_once, image_asset_id')
      .eq('conversation_id', params.conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(pageSize + 1);

    if (params.cursor) {
      query = query.or(
        `created_at.lt.${params.cursor.createdAt},and(created_at.eq.${params.cursor.createdAt},id.lt.${params.cursor.id})`
      );
    }

    const { data, error } = await query;

    if (error) {
      return getCachedMessagesAfterNetworkFailure(
        client,
        params.conversationId,
        params.cursor,
        pageSize,
        error
      );
    }

    const rawRows = data || [];
    const hasMore = rawRows.length > pageSize;
    const rows = hasMore ? rawRows.slice(0, pageSize) : rawRows;

    const messages: Message[] = rows.map((r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      senderId: r.sender_id,
      clientId: r.client_id,
      body: r.body,
      createdAt: r.created_at,
      editedAt: r.edited_at,
      isReadOnce: r.is_read_once,
      imageAssetId: r.image_asset_id ?? null,
    }));

    const last = messages[messages.length - 1];
    const nextCursor: MessageCursor | null = hasMore && last
      ? { createdAt: last.createdAt, id: last.id }
      : null;

    const user = await getLocalSessionUser(client);
    if (user) {
      try {
        await cacheMessages(user.id, messages);
      } catch (cacheError) {
        logOfflineCacheError('cache messages', cacheError);
      }
    }

    return {
      data: {
        messages,
        nextCursor,
        hasMore,
      },
      error: null,
    };
  } catch (err) {
    return getCachedMessagesAfterNetworkFailure(
      client,
      params.conversationId,
      params.cursor,
      pageSize,
      err
    );
  }
}

async function queueMessageAfterNetworkFailure(
  params: {
    conversationId: string;
    body: string;
    clientId: string;
    isReadOnce?: boolean;
    imageAssetId?: string | null;
  },
  client: SupabaseClient<Database>,
  error: unknown
): Promise<ApiResult<Message>> {
  const mappedError = mapError(error);
  if (mappedError.code !== 'NETWORK_ERROR') return { data: null, error: mappedError };

  const user = await getLocalSessionUser(client);
  if (!user) return { data: null, error: mappedError };

  try {
    const queued = await queueMessage(user.id, {
      id: `offline:${params.clientId}`,
      conversationId: params.conversationId,
      senderId: user.id,
      clientId: params.clientId,
      body: params.body,
      createdAt: new Date().toISOString(),
      isReadOnce: params.isReadOnce ?? false,
      imageAssetId: params.imageAssetId ?? null,
    });
    return { data: queued, error: null };
  } catch (cacheError) {
    logOfflineCacheError('queue an unsent message', cacheError);
    return { data: null, error: mapError(cacheError) };
  }
}

/**
 * Sends a message idempotently using send_message RPC.
 * Duplicate (sender_id, client_id) returns the original message cleanly without error.
 */
export async function sendMessage(
  params: {
    conversationId: string;
    body: string;
    clientId: string;
    isReadOnce?: boolean;
    imageAssetId?: string | null;
  },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Message>> {
  try {
    const { data, error } = await client.rpc('send_message', {
      p_conversation_id: params.conversationId,
      p_body: params.body,
      p_client_id: params.clientId,
      p_is_read_once: params.isReadOnce ?? false,
      p_image_asset_id: params.imageAssetId ?? null,
    });

    if (error) {
      return queueMessageAfterNetworkFailure(params, client, error);
    }

    const message: Message = {
      id: data.id,
      conversationId: data.conversation_id,
      senderId: data.sender_id,
      clientId: data.client_id,
      body: data.body,
      createdAt: data.created_at,
      editedAt: data.edited_at,
      isReadOnce: data.is_read_once,
      imageAssetId: data.image_asset_id ?? null,
    };
    const user = await getLocalSessionUser(client);
    if (user) {
      try {
        await cacheMessages(user.id, [message]);
      } catch (cacheError) {
        logOfflineCacheError('cache a sent message', cacheError);
      }
    }
    return { data: message, error: null };
  } catch (err) {
    return queueMessageAfterNetworkFailure(params, client, err);
  }
}

const activeOutboxSyncs = new Map<string, Promise<ApiResult<number>>>();

export function flushQueuedMessages(
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<number>> {
  const activeSync = activeOutboxSyncs.get(userId);
  if (activeSync) return activeSync;

  const sync = runQueuedMessageSync(userId, client).finally(() => {
    activeOutboxSyncs.delete(userId);
  });
  activeOutboxSyncs.set(userId, sync);
  return sync;
}

async function runQueuedMessageSync(
  userId: string,
  client: SupabaseClient<Database>
): Promise<ApiResult<number>> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { data: 0, error: null };
    }

    const currentUser = await getLocalSessionUser(client);
    if (!currentUser || currentUser.id !== userId) {
      return {
        data: null,
        error: { code: 'UNAUTHENTICATED', message: 'User session changed before messages could sync.' },
      };
    }

    const queuedMessages = await getQueuedMessages(userId);
    let syncedCount = 0;
    for (const queued of queuedMessages) {
      const { data, error } = await client.rpc('send_message', {
        p_conversation_id: queued.conversationId,
        p_body: queued.body,
        p_client_id: queued.clientId,
        p_is_read_once: queued.isReadOnce ?? false,
        p_image_asset_id: queued.imageAssetId ?? null,
      });

      if (error) {
        const mappedError = mapError(error);
        if (mappedError.code === 'NETWORK_ERROR') {
          return { data: null, error: mappedError };
        }

        const failedMessage: Message = {
          ...queued,
          deliveryStatus: 'failed',
        };
        await failQueuedMessage(userId, queued.clientId, failedMessage);
        notifyOfflineMessageSynced(failedMessage);
        continue;
      }

      const syncedMessage: Message = {
        id: data.id,
        conversationId: data.conversation_id,
        senderId: data.sender_id,
        clientId: data.client_id,
        body: data.body,
        createdAt: data.created_at,
        editedAt: data.edited_at,
        isReadOnce: data.is_read_once,
      };
      await completeQueuedMessage(userId, queued.clientId, syncedMessage);
      notifyOfflineMessageSynced(syncedMessage);
      syncedCount += 1;
    }

    return { data: syncedCount, error: null };
  } catch (error) {
    return { data: null, error: mapError(error) };
  }
}

/**
 * Updates last_read_at for the authenticated user in the specified conversation.
 */
export async function markRead(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('mark_read', {
      p_conversation_id: conversationId,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Acknowledges that messages in a conversation reached the receiver's device. */
export async function markDelivered(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('mark_delivered', {
      p_conversation_id: conversationId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Edits one of the authenticated user's messages within the server-side window. */
export async function editMessage(
  params: { messageId: string; body: string },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Message>> {
  try {
    const { data, error } = await client.rpc('edit_message', {
      p_message_id: params.messageId,
      p_body: params.body,
    });
    if (error) return { data: null, error: mapError(error) };

    const message: Message = {
      id: data.id,
      conversationId: data.conversation_id,
      senderId: data.sender_id,
      clientId: data.client_id,
      body: data.body,
      createdAt: data.created_at,
      editedAt: data.edited_at,
      isReadOnce: data.is_read_once,
      imageAssetId: data.image_asset_id ?? null,
    };
    const user = await getLocalSessionUser(client);
    if (user) {
      try {
        await patchCachedMessage(user.id, message);
      } catch (cacheError) {
        logOfflineCacheError('patch an edited message', cacheError);
      }
    }
    return { data: message, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Hard-deletes one of the authenticated user's messages for every member. */
export async function deleteMessage(
  messageId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('delete_message', {
      p_message_id: messageId,
    });
    if (error) return { data: null, error: mapError(error) };

    const user = await getLocalSessionUser(client);
    if (user) {
      try {
        await deleteCachedMessages(user.id, { id: messageId });
      } catch (cacheError) {
        logOfflineCacheError('remove a deleted message', cacheError);
      }
    }
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Burns read-once messages the caller has already read; returns removed IDs. */
export async function consumeReadOnce(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string[]>> {
  try {
    const { data, error } = await client.rpc('consume_read_once', {
      p_conversation_id: conversationId,
    });
    if (error) return { data: null, error: mapError(error) };

    const deletedIds = data ?? [];
    const user = await getLocalSessionUser(client);
    if (user) {
      try {
        for (const id of deletedIds) {
          await deleteCachedMessages(user.id, { id });
        }
      } catch (cacheError) {
        logOfflineCacheError('remove consumed read-once messages', cacheError);
      }
    }
    return { data: deletedIds, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Blocks another user.
 */
export async function blockUser(
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      return {
        data: null,
        error: { code: 'UNAUTHENTICATED', message: 'User is not signed in.' },
      };
    }

    const { error } = await client.from('blocks').insert({
      blocker_id: userData.user.id,
      blocked_id: userId,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Unblocks another user.
 */
export async function unblockUser(
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.from('blocks').delete().eq('blocked_id', userId);

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Submits an abuse report for a message or user.
 */
export async function reportContent(
  params: {
    messageId?: string;
    userId?: string;
    reason: string;
  },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('report_content', {
      p_message_id: params.messageId ?? (null as unknown as string),
      p_user_id: params.userId ?? (null as unknown as string),
      p_reason: params.reason,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Updates the user's last_seen_at timestamp (rate limited server-side to 1 per 10s).
 */
export async function updateLastSeen(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('update_last_seen');

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Subscribes to real-time incoming messages for the user.
 *
 * Ref-counted: one module-level channel per userId is shared across all callers.
 * The channel is created on the first subscriber and removed only when the last
 * subscriber leaves. Each caller's returned cleanup removes only its own listeners.
 *
 * IMPORTANT NOTE FOR UI BUILDERS:
 * Incoming realtime messages can duplicate the user's own optimistic sends and must
 * be de-duplicated by `clientId`.
 *
 * This function owns gap recovery: it triggers `onResync` on initial subscription,
 * on reconnection, on tab visibility change to visible, and on window focus.
 * UI builders should place their conversation/message refetch logic inside `onResync`.
 *
 * The third argument accepts either a legacy `onResync` callback or a handlers
 * object with `onResync`, `onUpdate`, `onDelete` and `onReceipt` listeners.
 * The underlying transport (Postgres Changes) is encapsulated and may be swapped for
 * Broadcast in future scaling revisions without breaking this signature.
 */

// One shared channel per userId, ref-counted across callers.
type MessageListener = (message: Message) => void;
type UpdateListener = (message: Message) => void;
type DeleteListener = (message: MessageDeleteInfo) => void;
type ReceiptListener = (receipt: ConversationReceipt) => void;
type ProfileListener = (profile: ProfileUpdate) => void;

interface UserSubscription {
  channel: RealtimeChannel;
  messageListeners: Set<MessageListener>;
  resyncListeners: Set<() => void>;
  updateListeners: Set<UpdateListener>;
  deleteListeners: Set<DeleteListener>;
  receiptListeners: Set<ReceiptListener>;
  profileListeners: Set<ProfileListener>;
  refCount: number;
}

const userSubscriptions = new Map<string, UserSubscription>();

type MessageRow = Database['public']['Tables']['messages']['Row'];
type MemberRow = Database['public']['Tables']['conversation_members']['Row'];
type ProfileRow = Database['public']['Tables']['profiles']['Row'];

function mapMessageRow(raw: Partial<MessageRow> | null | undefined): Message | null {
  if (!raw?.id || !raw.conversation_id || !raw.sender_id || !raw.client_id || !raw.body || !raw.created_at) {
    return null;
  }
  return {
    id: raw.id,
    conversationId: raw.conversation_id,
    senderId: raw.sender_id,
    clientId: raw.client_id,
    body: raw.body,
    createdAt: raw.created_at,
    editedAt: raw.edited_at ?? null,
    isReadOnce: raw.is_read_once ?? false,
    imageAssetId: raw.image_asset_id ?? null,
  };
}

function mapReceiptRow(raw: Partial<MemberRow> | null | undefined): ConversationReceipt | null {
  if (!raw?.conversation_id || !raw.user_id) return null;
  return {
    conversationId: raw.conversation_id,
    userId: raw.user_id,
    lastReadAt: raw.last_read_at ?? null,
    lastDeliveredAt: raw.last_delivered_at ?? null,
  };
}

function mapProfileRow(raw: Partial<ProfileRow> | null | undefined): ProfileUpdate | null {
  if (!raw?.id) return null;
  return {
    userId: raw.id,
    avatarSeed: raw.avatar_seed ?? null,
    displayName: raw.display_name ?? null,
    username: raw.username ?? null,
  };
}

function notifyListeners<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const listener of listeners) {
    try {
      listener(value);
    } catch {
      // ignore listener errors
    }
  }
}

function notifyVoidListeners(listeners: Set<() => void>): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

function normalizeHandlers(
  onResyncOrHandlers?: (() => void) | MessageSubscriptionHandlers
): MessageSubscriptionHandlers {
  if (typeof onResyncOrHandlers === 'function') {
    return { onResync: onResyncOrHandlers };
  }
  return onResyncOrHandlers ?? {};
}

export function subscribeToUserMessages(
  userId: string,
  onMessage: (message: Message) => void,
  onResyncOrHandlers?: (() => void) | MessageSubscriptionHandlers,
  client: SupabaseClient<Database> = defaultClient
): () => void {
  const handlers = normalizeHandlers(onResyncOrHandlers);
  const channelName = `user-messages:${userId}`;
  const ts = () => new Date().toISOString().split('T')[1].split('.')[0];

  // Get or create the shared subscription entry for this user.
  let sub: UserSubscription;
  const existing = userSubscriptions.get(userId);
  if (!existing) {
    console.log(`[${ts()}] [api] subscribeToUserMessages channel=${channelName} create`);

    const channel = client.channel(channelName);

    channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (payload) => {
        const message = mapMessageRow(payload.new as Partial<MessageRow>);
        if (!message) return;
        void cacheMessages(userId, [message]).catch((cacheError) => {
          logOfflineCacheError('cache a received message', cacheError);
        });
        notifyListeners(sub.messageListeners, message);
      }
    );

    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'messages' },
      (payload) => {
        const message = mapMessageRow(payload.new as Partial<MessageRow>);
        if (!message) return;
        void patchCachedMessage(userId, message).catch((cacheError) => {
          logOfflineCacheError('patch an updated message', cacheError);
        });
        notifyListeners(sub.updateListeners, message);
      }
    );

    channel.on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'messages' },
      (payload) => {
        const raw = payload.old as Partial<MessageRow>;
        const info: MessageDeleteInfo = {
          id: raw.id ?? '',
          clientId: raw.client_id ?? undefined,
          conversationId: raw.conversation_id ?? undefined,
        };
        if (!info.id && !info.clientId) return;
        void deleteCachedMessages(userId, info).catch((cacheError) => {
          logOfflineCacheError('remove a deleted message', cacheError);
        });
        notifyListeners(sub.deleteListeners, info);
      }
    );

    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'conversation_members' },
      (payload) => {
        const receipt = mapReceiptRow(payload.new as Partial<MemberRow>);
        if (receipt) notifyListeners(sub.receiptListeners, receipt);
      }
    );

    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'profiles' },
      (payload) => {
        const profile = mapProfileRow(payload.new as Partial<ProfileRow>);
        if (profile) notifyListeners(sub.profileListeners, profile);
      }
    );

    channel.subscribe((status) => {
      console.log(`[${ts()}] [api] channel ${channelName} status=${status}`);
      if (status === 'SUBSCRIBED') {
        console.log(`[${ts()}] [api] channel ${channelName} SUBSCRIBED -> calling onResync`);
        notifyVoidListeners(sub.resyncListeners);
      }
    });

    sub = {
      channel,
      messageListeners: new Set(),
      resyncListeners: new Set(),
      updateListeners: new Set(),
      deleteListeners: new Set(),
      receiptListeners: new Set(),
      profileListeners: new Set(),
      refCount: 0,
    };
    userSubscriptions.set(userId, sub);
  } else {
    sub = existing;
    console.log(`[${ts()}] [api] subscribeToUserMessages channel=${channelName} reuse (refCount=${sub.refCount})`);
  }

  // Register this caller's listeners.
  sub.messageListeners.add(onMessage);
  if (handlers.onResync) sub.resyncListeners.add(handlers.onResync);
  if (handlers.onUpdate) sub.updateListeners.add(handlers.onUpdate);
  if (handlers.onDelete) sub.deleteListeners.add(handlers.onDelete);
  if (handlers.onReceipt) sub.receiptListeners.add(handlers.onReceipt);
  if (handlers.onProfileUpdate) sub.profileListeners.add(handlers.onProfileUpdate);
  sub.refCount++;

  // Reconnection and gap-recovery event listeners (document-level, shared per user).
  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      console.log(`[${ts()}] [api] channel ${channelName} visibilitychange -> calling onResync`);
      notifyVoidListeners(sub.resyncListeners);
    }
  };

  const handleWindowFocus = () => {
    console.log(`[${ts()}] [api] channel ${channelName} window focus -> calling onResync`);
    notifyVoidListeners(sub.resyncListeners);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleWindowFocus);
  }

  // Cleanup: removes this caller's listeners; closes the channel only when the last caller leaves.
  return () => {
    console.log(`[${ts()}] [api] channel ${channelName} cleanup (refCount=${sub.refCount})`);
    sub.messageListeners.delete(onMessage);
    if (handlers.onResync) sub.resyncListeners.delete(handlers.onResync);
    if (handlers.onUpdate) sub.updateListeners.delete(handlers.onUpdate);
    if (handlers.onDelete) sub.deleteListeners.delete(handlers.onDelete);
    if (handlers.onReceipt) sub.receiptListeners.delete(handlers.onReceipt);
    if (handlers.onProfileUpdate) sub.profileListeners.delete(handlers.onProfileUpdate);
    sub.refCount--;

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleWindowFocus);
    }

    if (sub.refCount <= 0) {
      console.log(`[${ts()}] [api] channel ${channelName} last subscriber leaving -> unsubscribe`);
      sub.channel.unsubscribe();
      client.removeChannel(sub.channel);
      userSubscriptions.delete(userId);
    }
  };
}

// ---------------------------------------------------------------------------
// Authentication & User Management (REQ-AUTH-01)
// ---------------------------------------------------------------------------

const authListeners = new Set<(user: CurrentUser | null) => void>();

async function emitAuthChange(client: SupabaseClient<Database> = defaultClient): Promise<void> {
  const res = await getCurrentUser(client);
  for (const listener of authListeners) {
    try {
      listener(res.data);
    } catch {
      // ignore
    }
  }
}

/**
 * Initiates Google OAuth sign-in flow.
 */
export async function signInWithGoogle(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const redirectTo =
      typeof window !== 'undefined'
        ? `${window.location.origin}/chats`
        : undefined;

    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
      },
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Signs out the current user and clears local auth session.
 */
export async function signOut(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.auth.signOut();
    if (error) {
      return { data: null, error: mapError(error) };
    }
    for (const listener of authListeners) {
      try {
        listener(null);
      } catch {
        // ignore
      }
    }
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Gets the current authenticated user and their profile.
 */
export async function getCurrentUser(
  client: SupabaseClient<Database> = defaultClient,
  sessionUser?: User
): Promise<ApiResult<CurrentUser | null>> {
  let resolvedUser = sessionUser ?? null;
  try {
    resolvedUser = resolvedUser ?? await getLocalSessionUser(client);
    if (!resolvedUser) {
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError) {
        const mappedError = mapError(authError);
        return mappedError.code === 'NETWORK_ERROR'
          ? { data: null, error: mappedError }
          : { data: null, error: null };
      }
      resolvedUser = authData?.user ?? null;
    }

    if (!resolvedUser) {
      return { data: null, error: null };
    }

    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('id, username, display_name, username_set, avatar_seed')
      .eq('id', resolvedUser.id)
      .maybeSingle();

    if (profileError) {
      const mappedError = mapError(profileError);
      if (mappedError.code === 'NETWORK_ERROR') {
        try {
          const cachedProfile = await getCachedProfile(resolvedUser.id);
          if (cachedProfile) return { data: cachedProfile, error: null };
        } catch (cacheError) {
          return { data: null, error: mapError(cacheError) };
        }
      }
      return { data: null, error: mappedError };
    }

    if (profile) {
      const currentUser: CurrentUser = {
        id: profile.id,
        username: profile.username,
        displayName: profile.display_name,
        usernameSet: profile.username_set,
        avatarSeed: profile.avatar_seed,
      };
      try {
        await cacheProfile(currentUser);
      } catch (cacheError) {
        logOfflineCacheError('cache the current user profile', cacheError);
      }
      return { data: currentUser, error: null };
    }

    // Fallback if profile row is still being populated by handle_new_user trigger
    const metadata = resolvedUser.user_metadata || {};
    const currentUser: CurrentUser = {
      id: resolvedUser.id,
      username: (metadata.username as string) || resolvedUser.email?.split('@')[0] || 'user',
      displayName: (metadata.full_name as string) || (metadata.name as string) || 'User',
      usernameSet: false,
    };
    try {
      await cacheProfile(currentUser);
    } catch (cacheError) {
      logOfflineCacheError('cache the current user profile', cacheError);
    }
    return { data: currentUser, error: null };
  } catch (err) {
    const mappedError = mapError(err);
    if (mappedError.code === 'NETWORK_ERROR' && resolvedUser) {
      try {
        const cachedProfile = await getCachedProfile(resolvedUser.id);
        if (cachedProfile) return { data: cachedProfile, error: null };
      } catch (cacheError) {
        return { data: null, error: mapError(cacheError) };
      }
    }
    return { data: null, error: mappedError };
  }
}

/**
 * Subscribes to auth state changes (login, logout, token refresh).
 * The callback is invoked once immediately with the current state,
 * and again each time the auth state changes.
 */
export function onAuthChange(
  callback: (user: CurrentUser | null) => void,
  client: SupabaseClient<Database> = defaultClient
): () => void {
  authListeners.add(callback);
  const ts = () => new Date().toISOString().split('T')[1].split('.')[0];

  // Let Supabase's onAuthStateChange be the single source of truth.
  // It fires INITIAL_SESSION on subscribe, so we don't need a separate getCurrentUser call.
  const {
    data: { subscription },
  } = client.auth.onAuthStateChange(async (_event, session) => {
    console.log(`[${ts()}] [api] onAuthChange event=${_event} user=${session?.user?.id ?? 'null'}`);
    if (session?.user) {
      // Use the event's local session to avoid a remote auth.getUser call while offline.
      const res = await getCurrentUser(client, session.user);
      for (const listener of authListeners) {
        try {
          listener(res.data);
        } catch {
          // ignore
        }
      }
    } else {
      for (const listener of authListeners) {
        try {
          listener(null);
        } catch {
          // ignore
        }
      }
    }
  });

  return () => {
    authListeners.delete(callback);
    subscription.unsubscribe();
  };
}

// ---------------------------------------------------------------------------
// Settings RPCs / Fallbacks (REQ-SETTINGS-01, REQ-SETTINGS-02)
// ---------------------------------------------------------------------------

/**
 * Updates the display name for the current authenticated user.
 */
export async function updateDisplayName(
  displayName: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  const trimmed = displayName.trim();
  if (!trimmed || trimmed.length > 50) {
    return {
      data: null,
      error: { code: 'VALIDATION_ERROR', message: 'Display name must be between 1 and 50 characters.' },
    };
  }

  try {
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData?.user) {
      return {
        data: null,
        error: { code: 'UNAUTHENTICATED', message: 'User is not signed in.' },
      };
    }

    // Canonical contract: the RPC validates length and keeps profiles in sync.
    const { error } = await client.rpc('update_display_name', {
      p_display_name: trimmed,
    });

    if (error) {
      return { data: null, error: mapError(error) };
    }

    emitAuthChange(client);
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Lists users blocked by the authenticated user.
 */
export async function listBlockedUsers(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<BlockedUser[]>> {
  try {
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData?.user) {
      return {
        data: null,
        error: { code: 'UNAUTHENTICATED', message: 'User is not signed in.' },
      };
    }

    // Canonical contract: the settings RPC returns only public profile fields.
    const rpcRes = await client.rpc('list_blocked_users');
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      return {
        data: rpcRes.data.map((r) => ({
          id: r.id,
          username: r.username,
          displayName: r.display_name,
        })),
        error: null,
      };
    }

    // Fallback: direct query on blocks joined with profiles
    const { data, error } = await client
      .from('blocks')
      .select('blocked_id, profiles!blocks_blocked_id_fkey(id, username, display_name)')
      .eq('blocker_id', authData.user.id);

    if (error) {
      return { data: null, error: mapError(error) };
    }

    const blocked: BlockedUser[] = [];
    for (const row of data || []) {
      const p = row.profiles as unknown as { id: string; username: string; display_name: string } | null;
      if (p) {
        blocked.push({
          id: p.id,
          username: p.username,
          displayName: p.display_name,
        });
      }
    }

    return { data: blocked, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function createGroup(
  title: string,
  memberUsernames: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('create_group', {
      p_title: title,
      p_member_usernames: memberUsernames,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: data as string, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function addGroupMembers(
  conversationId: string,
  usernames: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Array<{ username: string; status: string }>>> {
  try {
    const { data, error } = await client.rpc('add_group_members', {
      p_conversation_id: conversationId,
      p_usernames: usernames,
    });
    if (error) return { data: null, error: mapError(error) };
    return {
      data: (data ?? []).map((r) => ({
        username: r.out_username,
        status: r.out_status,
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function removeGroupMember(
  conversationId: string,
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('remove_group_member', {
      p_conversation_id: conversationId,
      p_user_id: userId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function renameGroup(
  conversationId: string,
  title: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('rename_group', {
      p_conversation_id: conversationId,
      p_title: title,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: data as string, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function leaveGroup(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('leave_group', {
      p_conversation_id: conversationId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function deleteGroup(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('delete_group', {
      p_conversation_id: conversationId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function listGroupMembers(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<GroupMember[]>> {
  try {
    const { data, error } = await client.rpc('list_group_members', {
      p_conversation_id: conversationId,
    });
    if (error) return { data: null, error: mapError(error) };
    const members: GroupMember[] = (data || []).map((r) => ({
      userId: r.user_id,
      username: r.username,
      displayName: r.display_name,
      role: r.role === 'admin' ? 'admin' : 'member',
      joinedAt: r.joined_at,
      lastReadAt: r.last_read_at,
      avatarSeed: r.avatar_seed,
      avatarAssetId: r.avatar_asset_id ?? null,
    }));
    return { data: members, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function searchUsersByPrefix(
  query: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<UserProfilePreview[]>> {
  try {
    const { data, error } = await client.rpc('search_users_by_prefix', { p_query: query });
    if (error) return { data: null, error: mapError(error) };
    return {
      data: (data || []).map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        avatarSeed: r.avatar_seed ?? null,
        avatarAssetId: r.avatar_asset_id ?? null,
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function searchMessages(
  query: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Array<{ conversationId: string; messageId: string; body: string; createdAt: string }>>> {
  try {
    const { data, error } = await client.rpc('search_messages', { p_query: query });
    if (error) return { data: null, error: mapError(error) };
    return {
      data: (data || []).map((r) => ({
        conversationId: r.conversation_id,
        messageId: r.message_id,
        body: r.body,
        createdAt: r.created_at,
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function setTyping(
  conversationId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('set_typing', { p_conversation_id: conversationId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function updateGroupDescription(
  conversationId: string,
  description: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('update_group_description', {
      p_conversation_id: conversationId,
      p_description: description,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: (data as string) ?? '', error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function updateAvatarSeed(
  seed: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    // image-guard saves the seed and retires any uploaded photo in one RPC.
    const { data, error } = await client.functions.invoke('image-guard', {
      body: { action: 'setAvatarSeed', seed },
    });
    if (error) return { data: null, error: mapError(error) };
    emitAuthChange(client);
    const saved = (data as { seed?: string } | null)?.seed ?? seed;
    return { data: saved, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Sends a prompt to the ai-chat Supabase Edge Function (backed by Gemini).
 */
export async function sendAiPrompt(
  prompt: string,
  history: AiChatTurn[] = [],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<AiChatResponse>> {
  try {
    const { data, error } = await client.functions.invoke('ai-chat', {
      body: { prompt, history },
    });

    if (error) {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        try {
          const body = (await ctx.json()) as {
            error?: { code?: ApiError['code']; message?: string };
          };
          if (body?.error?.code) {
            return {
              data: null,
              error: {
                code: body.error.code,
                message: body.error.message || 'AI request failed.',
              },
            };
          }
        } catch {
          // ignore JSON parse failure on error body
        }
      }
      return { data: null, error: mapError(error) };
    }

    const payload = data as {
      data?: AiChatResponse;
      error?: ApiError;
    } | null;

    if (payload?.error) {
      return { data: null, error: payload.error };
    }

    if (!payload?.data?.reply) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'Empty AI response.' },
      };
    }

    return { data: payload.data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}


/**
 * Stream an AI prompt response chunk by chunk using fetch + ReadableStream.
 * Handles mid-character splits with TextDecoder({ stream: true }) and SSE lines.
 */
export async function streamAiPrompt({
  prompt,
  history = [],
  onChunk,
  onDone,
  onError,
  signal,
  client = defaultClient,
}: {
  prompt: string;
  history?: AiChatTurn[];
  onChunk: (text: string) => void;
  onDone: () => void;
  onError: (err: ApiError) => void;
  signal?: AbortSignal;
  client?: SupabaseClient<Database>;
}): Promise<void> {
  try {
    const sessionRes = await client.auth.getSession();
    const token = sessionRes.data.session?.access_token;
    if (!token) {
      onError({
        code: 'UNAUTHENTICATED',
        message: 'You must be signed in to talk to Thread AI.',
      });
      return;
    }

    const supabaseUrl =
      (client as unknown as { supabaseUrl?: string }).supabaseUrl ||
      import.meta.env.VITE_SUPABASE_URL;
    const anonKey =
      (client as unknown as { supabaseKey?: string }).supabaseKey ||
      import.meta.env.VITE_SUPABASE_ANON_KEY;

    const endpoint = `${supabaseUrl}/functions/v1/ai-chat`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: anonKey,
      },
      body: JSON.stringify({ prompt, history }),
      signal,
    });

    if (!res.ok) {
      let errBody: { error?: ApiError } | null = null;
      try {
        errBody = await res.json();
      } catch {
        // ignore
      }
      onError(
        errBody?.error || {
          code: 'OPERATION_FAILED',
          message: `AI request failed with status ${res.status}.`,
        }
      );
      return;
    }

    if (!res.body) {
      onError({ code: 'OPERATION_FAILED', message: 'No response body stream received.' });
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let currentEvent = 'message';

    let done = false;
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        onDone();
      }
    };
    while (!done) {
      const result = await reader.read();
      done = result.done;
      if (done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          currentEvent = 'message';
          continue;
        }

        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
          continue;
        }

        if (line.startsWith('data:')) {
          const jsonStr = line.slice(5).trim();
          try {
            const data = JSON.parse(jsonStr);
            if (currentEvent === 'done') {
              finish();
            } else if (currentEvent === 'error') {
              settled = true;
              onError({
                code: data.code || 'OPERATION_FAILED',
                message: data.message || 'Stream was interrupted.',
              });
            } else {
              if (typeof data.text === 'string' && data.text.length > 0) {
                onChunk(data.text);
              }
            }
          } catch {
            // Non-JSON SSE data
          }
        }
      }
    }

    if (buffer.trim()) {
      const line = buffer.trim();
      if (line.startsWith('data:')) {
        try {
          const data = JSON.parse(line.slice(5).trim());
          if (typeof data.text === 'string') {
            onChunk(data.text);
          }
        } catch {
          // ignore
        }
      }
    }

    // Always settle the UI, even if an upstream proxy strips the done event.
    finish();
  } catch (err: unknown) {
    if (signal?.aborted) {
      return;
    }
    onError(mapError(err));
  }
}


/**
 * Retrieves the caller's invite code, creating it if it doesn't exist yet.
 */
export async function getMyInviteCode(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('get_my_invite_code');
    if (error) return { data: null, error: mapError(error) };
    if (!data) return { data: null, error: { code: 'OPERATION_FAILED', message: 'Failed to retrieve invite code.' } };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Regenerates the caller's invite code, immediately invalidating the old code.
 */
export async function regenerateInviteCode(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('regenerate_invite_code');
    if (error) return { data: null, error: mapError(error) };
    if (!data) return { data: null, error: { code: 'OPERATION_FAILED', message: 'Failed to regenerate invite code.' } };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Resolves an invite code without revealing caller or inviter ID.
 * Returns avatar asset IDs only when the caller can view the uploaded image.
 */
export async function resolveInvite(
  code: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ResolvedInvite>> {
  try {
    const cleanCode = code.trim();
    const { data, error } = await client.rpc('resolve_invite', {
      p_code: cleanCode,
    });
    if (error) return { data: null, error: mapError(error) };
    const rows = data ?? [];
    if (!rows || rows.length === 0 || !rows[0].username) {
      return { data: null, error: { code: 'INVALID_INVITE', message: 'This invite link is invalid or has expired.' } };
    }
    return {
      data: {
        username: rows[0].username,
        displayName: rows[0].display_name,
        avatarSeed: rows[0].avatar_seed,
        avatarAssetId: rows[0].avatar_asset_id ?? null,
      },
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/**
 * Redeems an invite code for an authenticated user.
 * Returns the inviter's username so the client can trigger the new-chat confirmation.
 */
export async function redeemInvite(
  code: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const cleanCode = code.trim();
    const { data, error } = await client.rpc('redeem_invite', {
      p_code: cleanCode,
    });
    if (error) return { data: null, error: mapError(error) };
    if (!data) {
      return { data: null, error: { code: 'INVALID_INVITE', message: 'This invite link is invalid or has expired.' } };
    }
    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/* -------------------------------------------------------------------------- */
/* Forums: database + contract only. No UI is wired to these functions yet.   */
/* -------------------------------------------------------------------------- */

type ForumSummaryRow = Database['public']['Functions']['list_forums']['Returns'][number];
type ForumPostRow = Database['public']['Functions']['list_posts']['Returns'][number];
type ForumCommentRow = Database['public']['Functions']['list_comments']['Returns'][number];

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
  return {
    items,
    nextCursor: hasMore && last ? cursorOf(last) : null,
    hasMore,
  };
}

function mapForumSummary(row: ForumSummaryRow): ForumSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
    memberCount: Number(row.member_count),
    isMember: Boolean(row.is_member),
    canManageBanner: Boolean(row.can_manage_banner),
    bannerImageAssetId: row.banner_image_asset_id,
  };
}

function mapForumPost(row: ForumPostRow): ForumPost {
  return {
    id: row.id,
    forumId: row.forum_id,
    authorId: row.author_id,
    authorDisplayName: row.author_display_name,
    authorUsername: row.author_username,
    authorAvatarSeed: row.author_avatar_seed,
    authorAvatarAssetId: row.author_avatar_asset_id,
    imageAssetId: row.image_asset_id,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    deletedAt: row.deleted_at,
    commentCount: Number(row.comment_count),
  };
}

function mapForumComment(row: ForumCommentRow): ForumComment {
  return {
    id: row.id,
    postId: row.post_id,
    authorId: row.author_id,
    authorDisplayName: row.author_display_name,
    authorUsername: row.author_username,
    authorAvatarSeed: row.author_avatar_seed,
    authorAvatarAssetId: row.author_avatar_asset_id,
    imageAssetId: row.image_asset_id,
    body: row.body,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
  };
}

/** Signed-out preview: exactly four fields, no ids, posts, or member lists. */
export async function getForumPreview(
  slug: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ForumPreview>> {
  try {
    const { data, error } = await client.rpc('get_forum_preview', { p_slug: slug });
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return {
        data: null,
        error: { code: 'FORUM_UNAVAILABLE', message: 'This forum is unavailable.' },
      };
    }
    return {
      data: {
        name: row.name,
        slug: row.slug,
        description: row.description,
        memberCount: Number(row.member_count),
      },
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Returns only an active forum's banner asset id; safe for signed-out callers. */
export async function getForumBannerImage(
  slug: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ForumBannerImage>> {
  try {
    const { data, error } = await client.rpc('get_forum_banner_image', { p_slug: slug });
    if (error) return { data: null, error: mapError(error) };
    return { data: { assetId: data?.[0]?.asset_id ?? null }, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Moderators and owners may replace an uploaded banner for their own forum. */
export async function setForumBanner(
  forumId: string,
  imageAssetId: string | null,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('set_forum_banner', {
      p_forum_id: forumId,
      p_image_asset_id: imageAssetId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function listForums(
  params: { cursor?: ForumCursor; limit?: number } = {},
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Paginated<ForumSummary>>> {
  try {
    const limit = forumPageLimit(params.limit);
    const { data, error } = await client.rpc('list_forums', {
      p_cursor_created_at: params.cursor?.createdAt,
      p_cursor_id: params.cursor?.id,
      p_limit: limit,
    });
    if (error) return { data: null, error: mapError(error) };
    const rows = (data ?? []).map(mapForumSummary);
    return {
      data: paginateForumRows(rows, limit, (item) => ({
        createdAt: item.createdAt,
        id: item.id,
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function getForum(
  slug: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ForumSummary>> {
  try {
    const { data, error } = await client.rpc('get_forum', { p_slug: slug });
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return {
        data: null,
        error: { code: 'FORUM_UNAVAILABLE', message: 'This forum is unavailable.' },
      };
    }
    return { data: mapForumSummary(row), error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function createForum(
  params: { slug: string; name: string; description: string },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('create_forum', {
      p_slug: params.slug,
      p_name: params.name,
      p_description: params.description,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function archiveForum(
  forumId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('archive_forum', { p_forum_id: forumId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function promoteForumModerator(
  forumId: string,
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('promote_forum_moderator', {
      p_forum_id: forumId,
      p_user_id: userId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function joinForum(
  forumId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('join_forum', { p_forum_id: forumId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function leaveForum(
  forumId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('leave_forum', { p_forum_id: forumId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function listPosts(
  params: { forumId: string; cursor?: ForumCursor; limit?: number },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Paginated<ForumPost>>> {
  try {
    const limit = forumPageLimit(params.limit);
    const { data, error } = await client.rpc('list_posts', {
      p_forum_id: params.forumId,
      p_cursor_created_at: params.cursor?.createdAt,
      p_cursor_id: params.cursor?.id,
      p_limit: limit,
    });
    if (error) return { data: null, error: mapError(error) };
    const rows = (data ?? []).map(mapForumPost);
    return {
      data: paginateForumRows(rows, limit, (item) => ({
        createdAt: item.createdAt,
        id: item.id,
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function getPost(
  postId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ForumPost>> {
  try {
    const { data, error } = await client.rpc('get_post', { p_post_id: postId });
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return { data: null, error: { code: 'NOT_FOUND', message: 'The requested item could not be found.' } };
    }
    return { data: mapForumPost(row), error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function createPost(
  params: { forumId: string; title: string; body: string; imageAssetId?: string },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ForumPost>> {
  try {
    const { data, error } = await client.rpc('create_post', {
      p_forum_id: params.forumId,
      p_title: params.title,
      p_body: params.body,
      p_image_asset_id: params.imageAssetId,
    });
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return { data: null, error: { code: 'OPERATION_FAILED', message: 'The requested operation could not be completed.' } };
    }
    return { data: mapForumPost(row), error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function listComments(
  params: { postId: string; cursor?: ForumCursor; limit?: number },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<Paginated<ForumComment>>> {
  try {
    const limit = forumPageLimit(params.limit);
    const { data, error } = await client.rpc('list_comments', {
      p_post_id: params.postId,
      p_cursor_created_at: params.cursor?.createdAt,
      p_cursor_id: params.cursor?.id,
      p_limit: limit,
    });
    if (error) return { data: null, error: mapError(error) };
    const rows = (data ?? []).map(mapForumComment);
    return {
      data: paginateForumRows(rows, limit, (item) => ({
        createdAt: item.createdAt,
        id: item.id,
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function createComment(
  params: { postId: string; body: string; imageAssetId?: string },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<ForumComment>> {
  try {
    const { data, error } = await client.rpc('create_comment', {
      p_post_id: params.postId,
      p_body: params.body,
      p_image_asset_id: params.imageAssetId,
    });
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return { data: null, error: { code: 'OPERATION_FAILED', message: 'The requested operation could not be completed.' } };
    }
    return { data: mapForumComment(row), error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function deletePost(
  postId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('delete_post', { p_post_id: postId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function deleteComment(
  commentId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('delete_comment', { p_comment_id: commentId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Forum reports use the overloaded report_content RPC and store an immutable snapshot. */
export async function reportForumContent(
  params: { kind: 'post' | 'comment'; targetId: string; forumId: string; reason: string },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.rpc('report_content', {
      p_kind: params.kind,
      p_target_id: params.targetId,
      p_forum_id: params.forumId,
      p_reason: params.reason,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function resolveReport(
  reportId: string,
  status: 'actioned' | 'dismissed',
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('resolve_report', {
      p_report_id: reportId,
      p_status: status,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function banForumMember(
  forumId: string,
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('ban_forum_member', {
      p_forum_id: forumId,
      p_user_id: userId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function unbanForumMember(
  forumId: string,
  userId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('unban_forum_member', {
      p_forum_id: forumId,
      p_user_id: userId,
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/* -------------------------------------------------------------------------- */
/* Storage foundation: private image contract shared by chat, forum and avatar UI. */
/* -------------------------------------------------------------------------- */

function imageBucket(value: string): PreparedImageUpload['bucket'] {
  if (value === 'avatars' || value === 'forum-images' || value === 'chat-media') return value;
  throw new Error('OPERATION_FAILED: Unsupported image bucket');
}

function storageUsageFromRow(
  row: Database['public']['Functions']['get_storage_usage']['Returns'][number]
): StorageUsage {
  const raw = row.by_bucket;
  const buckets: Record<string, number> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, Json>)) {
      if (typeof value === 'number') buckets[key] = value;
    }
  }
  return {
    totalBytes: Number(row.total_bytes),
    byBucket: {
      avatars: buckets.avatars ?? 0,
      'forum-images': buckets['forum-images'] ?? 0,
      'chat-media': buckets['chat-media'] ?? 0,
    },
    limitBytes: Number(row.limit_bytes),
    refusalBytes: Number(row.refusal_bytes),
    imagesEnabled: Boolean(row.images_enabled),
    canAcceptUpload: Boolean(row.can_accept_upload),
    metadataSource: row.metadata_source,
  };
}

export async function prepareImageUpload(
  params: {
    bucket: PreparedImageUpload['bucket'];
    mimeType: string;
    sizeBytes: number;
    scopeId?: string;
  },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<PreparedImageUpload>> {
  try {
    const { data, error } = await client.rpc('prepare_image_upload', {
      p_bucket: params.bucket,
      p_mime_type: params.mimeType,
      p_size_bytes: params.sizeBytes,
      p_scope_id: params.scopeId,
    });
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'The requested operation could not be completed.' },
      };
    }
    return {
      data: { assetId: row.asset_id, bucket: imageBucket(row.bucket), path: row.path },
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function finalizeImageUpload(
  assetId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.rpc('finalize_image_upload', { p_asset_id: assetId });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function getAuthorizedImagePaths(
  assetIds: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<AuthorizedImagePath[]>> {
  try {
    const { data, error } = await client.rpc('authorize_image_read', { p_asset_ids: assetIds });
    if (error) return { data: null, error: mapError(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        bucket: imageBucket(row.bucket),
        path: row.path,
        expiresIn: Number(row.expires_in),
      })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Signed URLs are issued by the service-role image-guard Edge Function. */
export async function getSignedImageUrls(
  assetIds: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<SignedImageUrl[]>> {
  try {
    const { data, error } = await client.functions.invoke('image-guard', {
      body: { action: 'sign', assetIds },
    });
    if (error) return { data: null, error: mapError(error) };
    const urls = (data as { urls?: SignedImageUrl[] } | null)?.urls ?? [];
    return { data: urls, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Uploads bytes to the prepared private bucket path; no public bucket is used. */
export async function uploadImageObject(
  params: { prepared: PreparedImageUpload; file: File },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.storage
      .from(params.prepared.bucket)
      .upload(params.prepared.path, params.file, {
        contentType: params.file.type,
        upsert: false,
      });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Renderable signed URLs. In production this is the image-guard response. */
export async function getImagePreviewUrls(
  assetIds: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<SignedImageUrl[]>> {
  return getSignedImageUrls(assetIds, client);
}

/** Anonymous image-guard path, restricted to active public forum banners. */
export async function getPublicForumBannerUrls(
  assetIds: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<SignedImageUrl[]>> {
  try {
    const { data, error } = await client.functions.invoke('image-guard', {
      body: { action: 'signPublicBanners', assetIds },
    });
    if (error) return { data: null, error: mapError(error) };
    const urls = (data as { urls?: SignedImageUrl[] } | null)?.urls ?? [];
    return { data: urls, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Current user's latest ready uploaded avatar, or null when using a preset. */
export async function getMyAvatarAsset(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string | null>> {
  try {
    const { data, error } = await client.rpc('get_my_avatar_asset');
    if (error) return { data: null, error: mapError(error) };
    return { data: data ?? null, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Batched avatar lookup that never exposes assets the caller cannot view. */
export async function getVisibleAvatarAssets(
  userIds: string[],
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<VisibleAvatarAsset[]>> {
  try {
    const { data, error } = await client.rpc('get_visible_avatar_assets', {
      p_user_ids: userIds,
    });
    if (error) return { data: null, error: mapError(error) };
    return {
      data: (data ?? []).map((row) => ({ userId: row.user_id, assetId: row.asset_id })),
      error: null,
    };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function markImageOpened(
  assetId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<boolean>> {
  try {
    const { data, error } = await client.rpc('mark_image_opened', { p_asset_id: assetId });
    if (error) return { data: null, error: mapError(error) };
    return { data: Boolean(data), error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Replaces the current avatar and deletes the previous physical file. */
export async function replaceAvatar(
  assetId: string,
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.functions.invoke('image-guard', {
      body: { action: 'replaceAvatar', assetId },
    });
    if (error) return { data: null, error: mapError(error) };
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Removes the caller's uploaded avatar and its physical file. */
export async function removeAvatar(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<void>> {
  try {
    const { error } = await client.functions.invoke('image-guard', {
      body: { action: 'removeAvatar' },
    });
    if (error) return { data: null, error: mapError(error) };
    emitAuthChange(client);
    return { data: undefined, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

/** Creates the report and its admin-only quarantine snapshot atomically enough for UI use. */
export async function reportImage(
  params: { assetId: string; reason: string },
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<string>> {
  try {
    const { data, error } = await client.functions.invoke('image-guard', {
      body: { action: 'report', assetId: params.assetId, reason: params.reason },
    });
    if (error) return { data: null, error: mapError(error) };
    const reportId = (data as { reportId?: string } | null)?.reportId;
    if (!reportId) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'The requested operation could not be completed.' },
      };
    }
    return { data: reportId, error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}

export async function getStorageUsage(
  client: SupabaseClient<Database> = defaultClient
): Promise<ApiResult<StorageUsage>> {
  try {
    const { data, error } = await client.rpc('get_storage_usage');
    if (error) return { data: null, error: mapError(error) };
    const row = data?.[0];
    if (!row) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'The requested operation could not be completed.' },
      };
    }
    return { data: storageUsageFromRow(row), error: null };
  } catch (err) {
    return { data: null, error: mapError(err) };
  }
}
