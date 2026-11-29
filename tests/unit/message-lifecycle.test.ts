import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/offlineCache', () => ({
  cacheConversations: vi.fn().mockResolvedValue(undefined),
  cacheMessages: vi.fn().mockResolvedValue(undefined),
  cacheProfile: vi.fn().mockResolvedValue(undefined),
  completeQueuedMessage: vi.fn().mockResolvedValue(undefined),
  deleteCachedMessages: vi.fn().mockResolvedValue(undefined),
  failQueuedMessage: vi.fn().mockResolvedValue(undefined),
  getCachedConversations: vi.fn().mockResolvedValue([]),
  getCachedMessages: vi.fn().mockResolvedValue({ messages: [], nextCursor: null, hasMore: false }),
  getCachedProfile: vi.fn().mockResolvedValue(null),
  getQueuedMessages: vi.fn().mockResolvedValue([]),
  patchCachedMessage: vi.fn().mockResolvedValue(undefined),
  queueMessage: vi.fn().mockImplementation(async (_userId, message) => message),
}));

import {
  consumeReadOnce,
  deleteMessage,
  editMessage,
  markDelivered,
  sendMessage,
} from '../../src/lib/api';
import * as offlineCache from '../../src/lib/offlineCache';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';

type FakeClient = SupabaseClient<Database>;

const messageRow = {
  id: 'message-1',
  conversation_id: 'conversation-1',
  sender_id: 'user-1',
  client_id: 'client-1',
  body: 'Edited body',
  created_at: '2026-11-28T10:00:00.000Z',
  edited_at: '2026-11-28T10:05:00.000Z',
  is_read_once: true,
  image_asset_id: null,
};

function createClient(result: unknown, userId: string | null = null): {
  client: FakeClient;
  rpc: ReturnType<typeof vi.fn>;
} {
  const rpc = vi.fn().mockResolvedValue({ data: result, error: null });
  const client = {
    rpc,
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: userId ? { user: { id: userId } } : null },
        error: null,
      }),
    },
  } as unknown as FakeClient;
  return { client, rpc };
}

describe('message lifecycle client wrappers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes read-once through send_message and maps lifecycle fields', async () => {
    const { client, rpc } = createClient(messageRow);
    const res = await sendMessage(
      { conversationId: 'conversation-1', body: 'Edited body', clientId: 'client-1', isReadOnce: true },
      client
    );

    expect(rpc).toHaveBeenCalledWith('send_message', {
      p_conversation_id: 'conversation-1',
      p_body: 'Edited body',
      p_client_id: 'client-1',
      p_is_read_once: true,
      p_image_asset_id: null,
    });
    expect(res.data).toMatchObject({ editedAt: messageRow.edited_at, isReadOnce: true });
  });

  it('passes a chat image asset through send_message and maps it back', async () => {
    const { client, rpc } = createClient({ ...messageRow, image_asset_id: 'asset-1' });
    const res = await sendMessage(
      {
        conversationId: 'conversation-1',
        body: 'Image',
        clientId: 'client-2',
        imageAssetId: 'asset-1',
      },
      client
    );

    expect(rpc).toHaveBeenCalledWith('send_message', {
      p_conversation_id: 'conversation-1',
      p_body: 'Image',
      p_client_id: 'client-2',
      p_is_read_once: false,
      p_image_asset_id: 'asset-1',
    });
    expect(res.data?.imageAssetId).toBe('asset-1');
  });

  it('calls mark_delivered with the conversation id', async () => {
    const { client, rpc } = createClient(undefined);
    const res = await markDelivered('conversation-1', client);

    expect(rpc).toHaveBeenCalledWith('mark_delivered', { p_conversation_id: 'conversation-1' });
    expect(res.error).toBeNull();
  });

  it('edits a message and patches the offline cache', async () => {
    const { client, rpc } = createClient(messageRow, 'user-1');
    const res = await editMessage({ messageId: 'message-1', body: 'Edited body' }, client);

    expect(rpc).toHaveBeenCalledWith('edit_message', {
      p_message_id: 'message-1',
      p_body: 'Edited body',
    });
    expect(res.data?.body).toBe('Edited body');
    expect(offlineCache.patchCachedMessage).toHaveBeenCalledWith('user-1', expect.objectContaining({
      id: 'message-1',
      body: 'Edited body',
      editedAt: messageRow.edited_at,
    }));
  });

  it('deletes a message and removes it from the offline cache', async () => {
    const { client, rpc } = createClient(undefined, 'user-1');
    const res = await deleteMessage('message-1', client);

    expect(rpc).toHaveBeenCalledWith('delete_message', { p_message_id: 'message-1' });
    expect(res.error).toBeNull();
    expect(offlineCache.deleteCachedMessages).toHaveBeenCalledWith('user-1', {
      id: 'message-1',
    });
  });

  it('returns consumed read-once message ids', async () => {
    const { client, rpc } = createClient(['message-2', 'message-3']);
    const res = await consumeReadOnce('conversation-1', client);

    expect(rpc).toHaveBeenCalledWith('consume_read_once', {
      p_conversation_id: 'conversation-1',
    });
    expect(res.data).toEqual(['message-2', 'message-3']);
  });
});

void offlineCache;
