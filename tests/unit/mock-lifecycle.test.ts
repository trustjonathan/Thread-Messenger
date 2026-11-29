import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  consumeReadOnce,
  deleteMessage,
  editMessage,
  loadMessages,
  newClientId,
  sendMessage,
} from '../../src/lib/api.mock';

const ALICE_CONVERSATION = 'conv-1111-2222';
const OWN_SEED_ID = 'msg-seed-2';
const READ_ONCE_SEED_ID = 'msg-seed-read-once';

async function flushMockLatency(): Promise<void> {
  await vi.advanceTimersByTimeAsync(500);
}

describe('mock message lifecycle parity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('edits an own message and exposes the Edited fields', async () => {
    const sendPending = sendMessage({
      conversationId: ALICE_CONVERSATION,
      body: 'Fresh message to edit',
      clientId: newClientId(),
    });
    await flushMockLatency();
    const sent = await sendPending;
    expect(sent.error).toBeNull();

    const pending = editMessage({
      messageId: sent.data!.id,
      body: 'Mock edited body',
    });
    await flushMockLatency();
    const res = await pending;

    expect(res.error).toBeNull();
    expect(res.data?.body).toBe('Mock edited body');
    expect(res.data?.editedAt).toBeTruthy();
  });

  it('deletes an own message for every mock participant', async () => {
    const pending = deleteMessage(OWN_SEED_ID);
    await flushMockLatency();
    await pending;

    const messages = loadMessages({ conversationId: ALICE_CONVERSATION });
    await flushMockLatency();
    const res = await messages;

    expect(res.data?.messages.some((message) => message.id === OWN_SEED_ID)).toBe(false);
  });

  it('persists the read-once flag on sent messages', async () => {
    const clientId = newClientId();
    const pending = sendMessage({
      conversationId: ALICE_CONVERSATION,
      body: 'Mock read-once send',
      clientId,
      isReadOnce: true,
    });
    await flushMockLatency();
    const res = await pending;

    expect(res.data?.isReadOnce).toBe(true);
  });

  it('consumes read messages that are marked read-once', async () => {
    const pending = consumeReadOnce(ALICE_CONVERSATION);
    await flushMockLatency();
    const res = await pending;

    expect(res.data).toContain(READ_ONCE_SEED_ID);
  });
});
