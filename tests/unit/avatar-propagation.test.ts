import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { getPresetIdForSeed } from '../../src/lib/avatarPresets';
import type { ProfileUpdate } from '../../src/lib/api';
import * as mockApi from '../../src/lib/api.mock';

const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';
const avatarMigration = readFileSync(
  'supabase/migrations/20261130063019_avatar_asset_visibility_and_remove.sql',
  'utf8'
);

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

  it('mirrors visible uploaded avatar IDs and caller-owned removal', async () => {
    await mockApi.signInWithGoogle();
    const prepared = await mockApi.prepareImageUpload({
      bucket: 'avatars',
      mimeType: 'image/png',
      sizeBytes: 8,
    });
    expect(prepared.error).toBeNull();

    const png = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'avatar.png',
      { type: 'image/png' }
    );
    expect(
      (await mockApi.uploadImageObject({ prepared: prepared.data!, file: png })).error
    ).toBeNull();
    expect((await mockApi.finalizeImageUpload(prepared.data!.assetId)).error).toBeNull();

    const searched = await mockApi.searchUserByUsername('current_user');
    expect(searched.data?.avatarAssetId).toBe(prepared.data!.assetId);
    expect((await mockApi.getVisibleAvatarAssets([CURRENT_USER_ID])).data).toEqual([
      { userId: CURRENT_USER_ID, assetId: prepared.data!.assetId },
    ]);

    expect((await mockApi.removeAvatar()).error).toBeNull();
    expect((await mockApi.getMyAvatarAsset()).data).toBeNull();
    expect((await mockApi.removeAvatar()).error).toBeNull();
  });
});

describe('avatar asset contract', () => {
  it('gates avatar IDs and signed reads with the shared visibility predicate', () => {
    expect(avatarMigration).toContain('CREATE OR REPLACE FUNCTION private.can_view_avatar(p_owner_id uuid)');
    expect(avatarMigration).toContain('private.is_blocked_between(v_auth, p_owner_id)');
    expect(avatarMigration).toContain('fm1.left_at IS NULL');
    expect(avatarMigration).toContain('fm1.banned_at IS NULL');
    expect(avatarMigration).toContain('f.archived_at IS NULL');
    expect(avatarMigration).toContain('AND private.can_view_avatar(p_user_id)');

    const imageAuthorization = avatarMigration.split(
      'CREATE OR REPLACE FUNCTION private.can_view_image_asset(p_asset_id uuid)'
    )[1];
    expect(imageAuthorization).toBeTruthy();
    expect(imageAuthorization!.indexOf("IF v_asset.kind = 'avatar'")).toBeLessThan(
      imageAuthorization!.indexOf('IF private.is_platform_admin()')
    );
    expect(avatarMigration).toContain('CREATE OR REPLACE FUNCTION public.authorize_image_read(p_asset_ids uuid[])');
  });

  it('restricts remove_avatar to authenticated callers and returns cleanup paths', () => {
    expect(avatarMigration).toContain('CREATE OR REPLACE FUNCTION public.remove_avatar()');
    expect(avatarMigration).toContain('RETURNS TABLE (id uuid, bucket text, path text)');
    expect(avatarMigration).toContain('WHERE a.owner_id = auth.uid()');
    expect(avatarMigration).toContain('GRANT EXECUTE ON FUNCTION public.remove_avatar() TO authenticated;');
  });
});
