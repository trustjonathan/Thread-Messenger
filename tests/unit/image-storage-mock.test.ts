import { describe, expect, it } from 'vitest';
import {
  finalizeImageUpload,
  getAuthorizedImagePaths,
  getImagePreviewUrls,
  getMyAvatarAsset,
  getSignedImageUrls,
  getStorageUsage,
  getVisibleAvatarAssets,
  markImageOpened,
  prepareImageUpload,
  replaceAvatar,
  reportImage,
  updateAvatarSeed,
  uploadImageObject,
} from '../../src/lib/api.mock';
import * as realApi from '../../src/lib/api';

const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';

describe('image storage contract (mock parity)', () => {
  it('exports every storage wrapper from the real API', () => {
    for (const name of [
      'prepareImageUpload',
      'uploadImageObject',
      'finalizeImageUpload',
      'replaceAvatar',
      'getAuthorizedImagePaths',
      'getSignedImageUrls',
      'getImagePreviewUrls',
      'getMyAvatarAsset',
      'getVisibleAvatarAssets',
      'markImageOpened',
      'reportImage',
      'getStorageUsage',
    ]) {
      expect(typeof realApi[name as keyof typeof realApi]).toBe('function');
    }
  });

  it('prepares, finalizes, authorizes, and batch-signs avatar paths', async () => {
    const prepared = await prepareImageUpload({
      bucket: 'avatars',
      mimeType: 'image/png',
      sizeBytes: 4096,
    });
    expect(prepared.error).toBeNull();
    expect(prepared.data?.path).toMatch(
      /^[0-9a-f-]+\/[0-9a-f-]+\.png$/
    );

    const finalized = await finalizeImageUpload(prepared.data!.assetId);
    expect(finalized.error).toBeNull();

    const authorized = await getAuthorizedImagePaths([prepared.data!.assetId]);
    expect(authorized.data?.map((item) => item.id)).toEqual([prepared.data!.assetId]);

    const signed = await getSignedImageUrls([prepared.data!.assetId]);
    expect(signed.data).toHaveLength(1);
    expect(signed.data?.[0].url).toContain('mock-signed://avatars/');
    expect(Date.parse(signed.data![0].expiresAt)).toBeGreaterThan(Date.now());
  });

  it('stores mock bytes and returns renderable preview URLs', async () => {
    const prepared = await prepareImageUpload({
      bucket: 'forum-images',
      mimeType: 'image/png',
      sizeBytes: 4,
      scopeId: 'forum-development',
    });
    expect(prepared.error).toBeNull();

    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = {
      type: 'image/png',
      arrayBuffer: async () => bytes.buffer,
    } as File;
    const uploaded = await uploadImageObject({ prepared: prepared.data!, file });
    expect(uploaded.error).toBeNull();
    await finalizeImageUpload(prepared.data!.assetId);

    const signed = await getSignedImageUrls([prepared.data!.assetId]);
    expect(signed.data?.[0].url).toMatch(/^mock-signed:\/\/forum-images\//);

    const preview = await getImagePreviewUrls([prepared.data!.assetId]);
    expect(preview.data?.[0].id).toBe(prepared.data!.assetId);
    expect(preview.data?.[0].url).toMatch(/^data:image\/png;base64,/);
  });

  it('rejects invalid sizes, MIME types, and scope shapes with typed errors', async () => {
    const oversized = await prepareImageUpload({
      bucket: 'avatars',
      mimeType: 'image/png',
      sizeBytes: 102401,
    });
    expect(oversized.error?.code).toBe('VALIDATION_ERROR');

    const badMime = await prepareImageUpload({
      bucket: 'forum-images',
      mimeType: 'image/gif',
      sizeBytes: 100,
      scopeId: 'forum-1',
    });
    expect(badMime.error?.code).toBe('VALIDATION_ERROR');

    const avatarWithScope = await prepareImageUpload({
      bucket: 'avatars',
      mimeType: 'image/webp',
      sizeBytes: 100,
      scopeId: 'forum-1',
    });
    expect(avatarWithScope.error?.code).toBe('VALIDATION_ERROR');
  });

  it('deletes the previous ready avatar on replacement', async () => {
    const first = await prepareImageUpload({ bucket: 'avatars', mimeType: 'image/jpeg', sizeBytes: 100 });
    await finalizeImageUpload(first.data!.assetId);
    const second = await prepareImageUpload({ bucket: 'avatars', mimeType: 'image/jpeg', sizeBytes: 100 });
    await finalizeImageUpload(second.data!.assetId);

    const replaced = await replaceAvatar(second.data!.assetId);
    expect(replaced.error).toBeNull();

    const authorized = await getAuthorizedImagePaths([first.data!.assetId, second.data!.assetId]);
    expect(authorized.data?.map((item) => item.id)).toEqual([second.data!.assetId]);
  });

  it('clears the uploaded avatar when saving a preset seed', async () => {
    const prepared = await prepareImageUpload({
      bucket: 'avatars',
      mimeType: 'image/png',
      sizeBytes: 256,
    });
    await finalizeImageUpload(prepared.data!.assetId);
    expect((await getMyAvatarAsset()).data).toBe(prepared.data!.assetId);

    const saved = await updateAvatarSeed('aurora');
    expect(saved.error).toBeNull();
    expect(saved.data).toBe('aurora');
    expect((await getMyAvatarAsset()).data).toBeNull();
  });

  it('exposes the current avatar and only visible avatar assets', async () => {
    const prepared = await prepareImageUpload({
      bucket: 'avatars',
      mimeType: 'image/png',
      sizeBytes: 256,
    });
    expect(prepared.error).toBeNull();
    await finalizeImageUpload(prepared.data!.assetId);
    const replaced = await replaceAvatar(prepared.data!.assetId);
    expect(replaced.error).toBeNull();

    expect((await getMyAvatarAsset()).data).toBe(prepared.data!.assetId);
    expect(
      (await getVisibleAvatarAssets([CURRENT_USER_ID, 'unknown-user'])).data
    ).toEqual([{ userId: CURRENT_USER_ID, assetId: prepared.data!.assetId }]);
  });

  it('rate limits avatar uploads and keeps admin usage values bounded', async () => {
    let rateLimited = false;
    for (let index = 0; index < 100; index += 1) {
      const result = await prepareImageUpload({ bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 });
      if (result.error?.code === 'RATE_LIMITED') {
        rateLimited = true;
        break;
      }
    }
    expect(rateLimited).toBe(true);

    const usage = await getStorageUsage();
    expect(usage.error).toBeNull();
    expect(usage.data?.refusalBytes).toBe(858993459);
    expect(usage.data?.byBucket).toEqual({ avatars: 0, 'forum-images': 0, 'chat-media': 0 });
  });

  it('supports chat open and report contract shapes', async () => {
    const prepared = await prepareImageUpload({
      bucket: 'chat-media',
      mimeType: 'image/webp',
      sizeBytes: 204800,
      scopeId: 'conversation-1',
    });
    expect(prepared.error).toBeNull();
    await finalizeImageUpload(prepared.data!.assetId);

    const opened = await markImageOpened(prepared.data!.assetId);
    expect(opened.error).toBeNull();
    expect(typeof opened.data).toBe('boolean');

    const reported = await reportImage({ assetId: prepared.data!.assetId, reason: 'Spam' });
    expect(reported.error).toBeNull();
    expect(typeof reported.data).toBe('string');
  });
});
