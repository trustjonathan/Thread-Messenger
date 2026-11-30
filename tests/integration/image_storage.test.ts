import { describe, it, expect, beforeAll } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  finalizeImageUpload,
  getAuthorizedImagePaths,
  getMyAvatarAsset,
  getOrCreateDirectConversation,
  getStorageUsage,
  loadMessages,
  markImageOpened,
  newClientId,
  prepareImageUpload,
  sendMessage,
} from '../../src/lib/api';
import {
  createAuthenticatedClient,
  createServiceRoleClient,
  createTestClient,
} from './helpers';
import type { Database } from '../../src/types/database';

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngBlob(sizeBytes = 100): Blob {
  const bytes = new Uint8Array(sizeBytes);
  bytes.set(PNG_MAGIC);
  return new Blob([bytes], { type: 'image/png' });
}

describe('Image storage real-stack contract', { timeout: 90000, hookTimeout: 90000 }, () => {
  let clientA: SupabaseClient<Database>;
  let clientB: SupabaseClient<Database>;
  let clientC: SupabaseClient<Database>;
  let service: SupabaseClient<Database>;
  let userAId: string;
  let userBId: string;
  let userCId: string;
  let conversationId: string;

  beforeAll(async () => {
    const root = createTestClient();
    service = createServiceRoleClient();
    const stamp = Date.now().toString(36);

    const signUp = async (label: string) => {
      const username = `storage_${label}_${stamp}`;
      const { data, error } = await root.auth.signUp({
        email: `${username}@storage.test`,
        password: 'StorageTest123!',
        options: { data: { username, display_name: `Storage ${label}` } },
      });
      if (error || !data.user || !data.session) {
        throw new Error(`Failed to sign up ${label}: ${error?.message}`);
      }
      return { id: data.user.id, client: await createAuthenticatedClient(data.session) };
    };

    const a = await signUp('a');
    const b = await signUp('b');
    const c = await signUp('c');
    userAId = a.id;
    userBId = b.id;
    userCId = c.id;
    clientA = a.client;
    clientB = b.client;
    clientC = c.client;

    const conversation = await getOrCreateDirectConversation(userBId, clientA);
    expect(conversation.error).toBeNull();
    conversationId = conversation.data!;
  }, 120000);

  it('allows an own-path upload, finalizes it, and authorizes reads by visibility', async () => {
    const prepared = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    expect(prepared.error).toBeNull();

    const uploaded = await clientA.storage
      .from('avatars')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(uploaded.error).toBeNull();

    const finalized = await finalizeImageUpload(prepared.data!.assetId, clientA);
    expect(finalized.error).toBeNull();

    const owner = await getAuthorizedImagePaths([prepared.data!.assetId], clientA);
    expect(owner.error).toBeNull();
    expect(owner.data).toHaveLength(1);
    expect(owner.data?.[0]).toMatchObject({
      id: prepared.data!.assetId,
      bucket: 'avatars',
      path: prepared.data!.path,
      expiresIn: 600,
    });

    const peer = await getAuthorizedImagePaths([prepared.data!.assetId], clientB);
    expect(peer.error).toBeNull();
    expect(peer.data).toHaveLength(1);

    const stranger = await getAuthorizedImagePaths([prepared.data!.assetId], clientC);
    expect(stranger.error).toBeNull();
    expect(stranger.data).toEqual([]);

    const listedByService = await service.storage.from('avatars').list(userAId);
    expect(listedByService.error).toBeNull();
    expect(listedByService.data?.some((item) => item.name === prepared.data!.path.split('/')[1])).toBe(true);

    const listedByClient = await clientA.storage.from('avatars').list(userAId);
    expect(listedByClient.error !== null || listedByClient.data?.length === 0).toBe(true);

    const download = await clientA.storage.from('avatars').download(prepared.data!.path);
    expect(download.error).not.toBeNull();
  });

  it('retires an uploaded avatar when a preset seed is saved', async () => {
    const prepared = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    expect(prepared.error).toBeNull();
    const uploaded = await clientA.storage
      .from('avatars')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(uploaded.error).toBeNull();
    expect((await finalizeImageUpload(prepared.data!.assetId, clientA)).error).toBeNull();
    expect((await getMyAvatarAsset(clientA)).data).toBe(prepared.data!.assetId);

    const retired = await clientA.rpc('set_avatar_seed', { p_seed: 'aurora' });
    expect(retired.error).toBeNull();
    expect(retired.data?.some((row) => row.id === prepared.data!.assetId)).toBe(true);
    expect((await getMyAvatarAsset(clientA)).data).toBeNull();

    const profile = await clientA
      .from('profiles')
      .select('avatar_seed')
      .eq('id', userAId)
      .single();
    expect(profile.error).toBeNull();
    expect(profile.data?.avatar_seed).toBe('aurora');
  });

  it('rejects cross-user and anonymous uploads to a prepared own path', async () => {
    const prepared = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    expect(prepared.error).toBeNull();

    const crossUser = await clientB.storage
      .from('avatars')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(crossUser.error).not.toBeNull();

    const root = createTestClient();
    const anonymous = await root.storage
      .from('avatars')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(anonymous.error).not.toBeNull();
  });

  it('keeps chat media readable only to active, unblocked conversation members', async () => {
    const prepared = await prepareImageUpload(
      {
        bucket: 'chat-media',
        mimeType: 'image/png',
        sizeBytes: 100,
        scopeId: conversationId,
      },
      clientA
    );
    expect(prepared.error).toBeNull();

    const uploaded = await clientA.storage
      .from('chat-media')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(uploaded.error).toBeNull();
    expect((await finalizeImageUpload(prepared.data!.assetId, clientA)).error).toBeNull();

    const peer = await getAuthorizedImagePaths([prepared.data!.assetId], clientB);
    expect(peer.data).toHaveLength(1);

    const opened = await markImageOpened(prepared.data!.assetId, clientB);
    expect(opened.error).toBeNull();
    expect(typeof opened.data).toBe('boolean');

    const blocked = await clientA.from('blocks').insert({
      blocker_id: userAId,
      blocked_id: userBId,
    });
    expect(blocked.error).toBeNull();

    const afterBlock = await getAuthorizedImagePaths([prepared.data!.assetId], clientB);
    expect(afterBlock.error).toBeNull();
    expect(afterBlock.data).toEqual([]);

    await clientA.from('blocks').delete().eq('blocked_id', userBId);
  });

  it('attaches a ready chat-media asset and rejects foreign, wrong-scope, and pending assets', async () => {
    const prepared = await prepareImageUpload(
      {
        bucket: 'chat-media',
        mimeType: 'image/png',
        sizeBytes: 100,
        scopeId: conversationId,
      },
      clientA
    );
    expect(prepared.error).toBeNull();

    const uploaded = await clientA.storage
      .from('chat-media')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(uploaded.error).toBeNull();
    expect((await finalizeImageUpload(prepared.data!.assetId, clientA)).error).toBeNull();

    const sent = await sendMessage(
      {
        conversationId,
        body: 'Image',
        clientId: newClientId(),
        imageAssetId: prepared.data!.assetId,
      },
      clientA
    );
    expect(sent.error).toBeNull();
    expect(sent.data?.imageAssetId).toBe(prepared.data!.assetId);

    const loaded = await loadMessages({ conversationId, limit: 50 }, clientB);
    expect(loaded.error).toBeNull();
    expect(loaded.data?.messages.some((m) => m.imageAssetId === prepared.data!.assetId)).toBe(true);

    const foreign = await sendMessage(
      {
        conversationId,
        body: 'Image',
        clientId: newClientId(),
        imageAssetId: prepared.data!.assetId,
      },
      clientB
    );
    expect(foreign.error?.code).toBe('VALIDATION_ERROR');

    const otherConversation = await getOrCreateDirectConversation(userCId, clientA);
    expect(otherConversation.error).toBeNull();
    const wrongScope = await prepareImageUpload(
      {
        bucket: 'chat-media',
        mimeType: 'image/png',
        sizeBytes: 100,
        scopeId: otherConversation.data!,
      },
      clientA
    );
    expect(wrongScope.error).toBeNull();
    const wrongScopeUpload = await clientA.storage
      .from('chat-media')
      .upload(wrongScope.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(wrongScopeUpload.error).toBeNull();
    expect((await finalizeImageUpload(wrongScope.data!.assetId, clientA)).error).toBeNull();

    const wrongScopeSend = await sendMessage(
      {
        conversationId,
        body: 'Image',
        clientId: newClientId(),
        imageAssetId: wrongScope.data!.assetId,
      },
      clientA
    );
    expect(wrongScopeSend.error?.code).toBe('VALIDATION_ERROR');

    const pending = await prepareImageUpload(
      {
        bucket: 'chat-media',
        mimeType: 'image/png',
        sizeBytes: 100,
        scopeId: conversationId,
      },
      clientA
    );
    expect(pending.error).toBeNull();
    const pendingSend = await sendMessage(
      {
        conversationId,
        body: 'Image',
        clientId: newClientId(),
        imageAssetId: pending.data!.assetId,
      },
      clientA
    );
    expect(pendingSend.error?.code).toBe('VALIDATION_ERROR');
  });

  it('marks the previous avatar deleted when replace_avatar is called', async () => {
    const first = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    await clientA.storage
      .from('avatars')
      .upload(first.data!.path, pngBlob(), { contentType: 'image/png' });
    await finalizeImageUpload(first.data!.assetId, clientA);

    const second = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    await clientA.storage
      .from('avatars')
      .upload(second.data!.path, pngBlob(), { contentType: 'image/png' });
    await finalizeImageUpload(second.data!.assetId, clientA);

    const replaced = await clientA.rpc('replace_avatar', { p_asset_id: second.data!.assetId });
    expect(replaced.error).toBeNull();

    const authorized = await getAuthorizedImagePaths(
      [first.data!.assetId, second.data!.assetId],
      clientA
    );
    expect(authorized.data?.map((item) => item.id)).toEqual([second.data!.assetId]);
  });

  it('keeps report snapshots service-role-only and denies budget usage to non-admins', async () => {
    const prepared = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    await clientA.storage
      .from('avatars')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    await finalizeImageUpload(prepared.data!.assetId, clientA);

    const report = await clientB.rpc('report_image', {
      p_asset_id: prepared.data!.assetId,
      p_reason: 'Inappropriate image',
    });
    expect(report.error).toBeNull();
    expect(typeof report.data).toBe('string');

    const snapshot = await service.rpc('authorize_report_snapshot', {
      p_report_id: report.data!,
    });
    expect(snapshot.error).toBeNull();
    expect(snapshot.data).toHaveLength(1);
    expect(snapshot.data?.[0]).toMatchObject({
      report_id: report.data,
      asset_id: prepared.data!.assetId,
    });

    const clientSnapshot = await clientA.rpc('authorize_report_snapshot', {
      p_report_id: report.data!,
    });
    expect(clientSnapshot.error).not.toBeNull();

    const usage = await getStorageUsage(clientC);
    expect(usage.error?.code).toBe('OPERATION_FAILED');
  });

  it('removes only the caller avatar, returns its path for cleanup, and is idempotent', async () => {
    const uploadAvatar = async (client: SupabaseClient<Database>) => {
      const prepared = await prepareImageUpload(
        { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
        client
      );
      expect(prepared.error).toBeNull();
      const uploaded = await client.storage
        .from('avatars')
        .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
      expect(uploaded.error).toBeNull();
      expect((await finalizeImageUpload(prepared.data!.assetId, client)).error).toBeNull();
      return prepared.data!;
    };

    const avatarA = await uploadAvatar(clientA);
    const avatarB = await uploadAvatar(clientB);
    const before = await getAuthorizedImagePaths([avatarA.assetId, avatarB.assetId], clientB);
    expect(before.data?.map((row) => row.id).sort()).toEqual([avatarA.assetId, avatarB.assetId].sort());

    const removedB = await clientB.rpc('remove_avatar');
    expect(removedB.error).toBeNull();
    expect(removedB.data).toEqual(
      expect.arrayContaining([
        { id: avatarB.assetId, bucket: 'avatars', path: avatarB.path },
      ])
    );

    const afterB = await getAuthorizedImagePaths([avatarA.assetId, avatarB.assetId], clientB);
    expect(afterB.data?.map((row) => row.id)).toEqual([avatarA.assetId]);
    expect((await clientB.rpc('remove_avatar')).data).toEqual([]);

    const removedA = await clientA.rpc('remove_avatar');
    expect(removedA.error).toBeNull();
    expect(removedA.data).toEqual(
      expect.arrayContaining([
        { id: avatarA.assetId, bucket: 'avatars', path: avatarA.path },
      ])
    );
    expect((await clientA.rpc('remove_avatar')).data).toEqual([]);
  });
});
