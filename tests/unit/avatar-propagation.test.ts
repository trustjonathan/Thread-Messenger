import { describe, expect, it } from 'vitest';
import { getPresetIdForSeed } from '../../src/lib/avatarPresets';
import type { ProfileUpdate } from '../../src/lib/api';
import * as mockApi from '../../src/lib/api.mock';

const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';

describe('avatar preset selection', () => {
  it('maps a stored seed back to its preset id', () => {
    expect(getPresetIdForSeed('aurora')).toBe('avatar-1');
    expect(getPresetIdForSeed('yara')).toBe('avatar-24');
  });

  it('falls back to Default for a cleared or unknown seed', () => {
    expect(getPresetIdForSeed(null)).toBe('default');
    expect(getPresetIdForSeed('')).toBe('default');
    expect(getPresetIdForSeed('not-a-preset')).toBe('default');
  });
});

describe('avatar propagation', () => {
  it('mutates the current profile and emits live profile updates, including clears', async () => {
    await mockApi.signInWithGoogle();
    const updates: ProfileUpdate[] = [];
    const unsubscribe = mockApi.subscribeToUserMessages(
      CURRENT_USER_ID,
      () => {},
      { onProfileUpdate: (profile) => updates.push(profile) }
    );

    const saved = await mockApi.updateAvatarSeed('aurora');
    expect(saved.error).toBeNull();
    expect(saved.data).toBe('aurora');
    expect((await mockApi.getCurrentUser()).data?.avatarSeed).toBe('aurora');
    expect(updates.at(-1)).toMatchObject({ userId: CURRENT_USER_ID, avatarSeed: 'aurora' });

    const cleared = await mockApi.updateAvatarSeed('');
    expect(cleared.data).toBe('');
    expect((await mockApi.getCurrentUser()).data?.avatarSeed).toBeNull();
    expect(updates.at(-1)).toMatchObject({ userId: CURRENT_USER_ID, avatarSeed: null });

    unsubscribe();
  });

  it('exposes peer avatar seeds in conversation summaries', async () => {
    const res = await mockApi.listConversations();
    const alice = res.data?.find((conv) => conv.otherUser?.username === 'alice');
    expect(alice?.otherUser?.avatarSeed).toBe('basil');
  });

  it('exposes avatar seeds in exact username search', async () => {
    const res = await mockApi.searchUserByUsername('charlie');
    expect(res.data?.avatarSeed).toBe('dahlia');
  });
});
