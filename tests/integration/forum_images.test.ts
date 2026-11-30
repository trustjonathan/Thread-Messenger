import { execSync } from 'child_process';
import { describe, it, expect, beforeAll } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  archiveForum,
  createComment,
  createPost,
  deleteComment,
  deletePost,
  finalizeImageUpload,
  getAuthorizedImagePaths,
  getForum,
  getForumBannerImage,
  getForumPreview,
  getPost,
  getVisibleAvatarAssets,
  joinForum,
  listComments,
  listPosts,
  prepareImageUpload,
  setForumBanner,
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

describe('Forum images real-stack contract', { timeout: 120000, hookTimeout: 120000 }, () => {
  let anonClient: SupabaseClient<Database>;
  let service: SupabaseClient<Database>;
  let clientA: SupabaseClient<Database>;
  let clientB: SupabaseClient<Database>;
  let clientC: SupabaseClient<Database>;
  let userAId: string;
  let forumId: string;
  let forumSlug: string;

  async function uploadForumImage(client: SupabaseClient<Database>) {
    const prepared = await prepareImageUpload(
      { bucket: 'forum-images', mimeType: 'image/png', sizeBytes: 100, scopeId: forumId },
      client
    );
    expect(prepared.error).toBeNull();
    const uploaded = await client.storage
      .from('forum-images')
      .upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' });
    expect(uploaded.error).toBeNull();
    expect((await finalizeImageUpload(prepared.data!.assetId, client)).error).toBeNull();
    return prepared.data!.assetId;
  }

  async function expectRetired(assetId: string) {
    const row = await service
      .from('image_assets')
      .select('status, storage_deleted_at')
      .eq('id', assetId)
      .single();
    expect(row.error).toBeNull();
    expect(row.data?.status).toBe('deleted');
    expect(row.data?.storage_deleted_at).toBeNull();
  }

  beforeAll(async () => {
    anonClient = createTestClient();
    service = createServiceRoleClient();
    const stamp = Date.now().toString(36);

    const signUp = async (label: string) => {
      const username = `forum_img_${label}_${stamp}`;
      const auth = await anonClient.auth.signUp({
        email: `${username}@integration.test`,
        password: 'TestPassword123!',
        options: { data: { username, display_name: username } },
      });
      if (auth.error || !auth.data.user || !auth.data.session) {
        throw new Error(`Failed to sign up ${label}: ${auth.error?.message}`);
      }
      return {
        id: auth.data.user.id,
        client: await createAuthenticatedClient(auth.data.session),
      };
    };

    const a = await signUp('a');
    const b = await signUp('b');
    const c = await signUp('c');
    userAId = a.id;
    clientA = a.client;
    clientB = b.client;
    clientC = c.client;

    const forum = await getForum('development', anonClient);
    expect(forum.error).toBeNull();
    forumId = forum.data!.id;
    forumSlug = forum.data!.slug;

    expect((await joinForum(forumId, clientA)).error).toBeNull();
    expect((await joinForum(forumId, clientB)).error).toBeNull();
    execSync(
      `supabase db query --local "UPDATE public.forum_members SET role = 'moderator' WHERE forum_id = '${forumId}' AND user_id = '${userAId}'"`,
      { encoding: 'utf8', stdio: 'pipe' }
    );
  }, 180000);

  it('round-trips post and comment attachment ids without exposing profile fields', async () => {
    const postImageId = await uploadForumImage(clientA);
    const commentImageId = await uploadForumImage(clientA);

    const post = await createPost(
      {
        forumId,
        title: 'Image attachment contract',
        body: 'This post carries one forum-scoped image.',
        imageAssetId: postImageId,
      },
      clientA
    );
    expect(post.error).toBeNull();
    expect(post.data?.imageAssetId).toBe(postImageId);
    expect(post.data?.authorAvatarAssetId).toBeNull();
    expect(Object.keys(post.data ?? {}).sort()).toContain('authorDisplayName');
    expect(Object.keys(post.data ?? {}).sort()).not.toContain('email');

    const fetched = await getPost(post.data!.id, clientB);
    expect(fetched.data?.imageAssetId).toBe(postImageId);

    const listed = await listPosts({ forumId }, clientB);
    expect(listed.data?.items.find((item) => item.id === post.data!.id)?.imageAssetId).toBe(postImageId);

    const comment = await createComment(
      { postId: post.data!.id, body: 'Comment image', imageAssetId: commentImageId },
      clientA
    );
    expect(comment.error).toBeNull();
    expect(comment.data?.imageAssetId).toBe(commentImageId);

    const comments = await listComments({ postId: post.data!.id }, clientB);
    expect(comments.data?.items.find((item) => item.id === comment.data!.id)?.imageAssetId).toBe(
      commentImageId
    );

    expect((await deleteComment(comment.data!.id, clientA)).error).toBeNull();
    await expectRetired(commentImageId);
    expect((await deletePost(post.data!.id, clientA)).error).toBeNull();
    await expectRetired(postImageId);
  });

  it('authorizes only the active public banner and keeps preview at four fields', async () => {
    const bannerId = await uploadForumImage(clientA);
    const nonBannerId = await uploadForumImage(clientA);

    expect((await setForumBanner(forumId, bannerId, clientA)).error).toBeNull();
    const denied = await setForumBanner(forumId, bannerId, clientB);
    expect(denied.error?.code).toBe('OPERATION_FAILED');

    const forum = await getForum(forumSlug, anonClient);
    expect(forum.data?.bannerImageAssetId).toBe(bannerId);

    const preview = await getForumPreview(forumSlug, anonClient);
    expect(Object.keys(preview.data ?? {}).sort()).toEqual([
      'description',
      'memberCount',
      'name',
      'slug',
    ]);

    const banner = await getForumBannerImage(forumSlug, anonClient);
    expect(banner.data?.assetId).toBe(bannerId);

    const authorized = await anonClient.rpc('authorize_public_forum_banner', {
      p_asset_ids: [bannerId, nonBannerId],
    });
    expect(authorized.error).toBeNull();
    expect(authorized.data?.map((item) => item.id)).toEqual([bannerId]);

    const replacementBannerId = await uploadForumImage(clientA);
    expect((await setForumBanner(forumId, replacementBannerId, clientA)).error).toBeNull();
    const replacedForum = await getForum(forumSlug, anonClient);
    expect(replacedForum.data?.bannerImageAssetId).toBe(replacementBannerId);
    await expectRetired(bannerId);

    expect((await setForumBanner(forumId, null, clientA)).error).toBeNull();
    const removed = await getForumBannerImage(forumSlug, anonClient);
    expect(removed.data?.assetId ?? null).toBeNull();
    const noLongerPublic = await anonClient.rpc('authorize_public_forum_banner', {
      p_asset_ids: [bannerId, replacementBannerId],
    });
    expect(noLongerPublic.data).toEqual([]);
    await expectRetired(replacementBannerId);
  });

  it('exposes uploaded avatars only to owners, peers, and forum co-members', async () => {
    const prepared = await prepareImageUpload(
      { bucket: 'avatars', mimeType: 'image/png', sizeBytes: 100 },
      clientA
    );
    expect(prepared.error).toBeNull();
    expect(
      (await clientA.storage.from('avatars').upload(prepared.data!.path, pngBlob(), { contentType: 'image/png' })).error
    ).toBeNull();
    expect((await finalizeImageUpload(prepared.data!.assetId, clientA)).error).toBeNull();
    const replaced = await clientA.rpc('replace_avatar', { p_asset_id: prepared.data!.assetId });
    expect(replaced.error).toBeNull();

    const owner = await getVisibleAvatarAssets([userAId], clientA);
    expect(owner.data?.map((item) => item.assetId)).toEqual([prepared.data!.assetId]);

    const coMember = await getVisibleAvatarAssets([userAId], clientB);
    expect(coMember.data?.map((item) => item.assetId)).toEqual([prepared.data!.assetId]);

    const stranger = await getVisibleAvatarAssets([userAId], clientC);
    expect(stranger.data).toEqual([]);

    const peerPaths = await getAuthorizedImagePaths([prepared.data!.assetId], clientB);
    expect(peerPaths.data?.map((item) => item.id)).toEqual([prepared.data!.assetId]);
    const strangerPaths = await getAuthorizedImagePaths([prepared.data!.assetId], clientC);
    expect(strangerPaths.data).toEqual([]);
  });

  it('retires banner, post and comment images when a forum is archived', async () => {
    const bannerId = await uploadForumImage(clientA);
    const postImageId = await uploadForumImage(clientA);
    const commentImageId = await uploadForumImage(clientA);

    expect((await setForumBanner(forumId, bannerId, clientA)).error).toBeNull();
    const post = await createPost(
      {
        forumId,
        title: 'Archive cleanup contract',
        body: 'This post is attached before the forum is archived.',
        imageAssetId: postImageId,
      },
      clientA
    );
    expect(post.error).toBeNull();
    const comment = await createComment(
      { postId: post.data!.id, body: 'Archive cleanup comment', imageAssetId: commentImageId },
      clientA
    );
    expect(comment.error).toBeNull();

    execSync(
      `supabase db query --local "INSERT INTO private.platform_admins (user_id) VALUES ('${userAId}') ON CONFLICT DO NOTHING"`,
      { encoding: 'utf8', stdio: 'pipe' }
    );
    try {
      expect((await archiveForum(forumId, clientA)).error).toBeNull();
      await expectRetired(bannerId);
      await expectRetired(postImageId);
      await expectRetired(commentImageId);
    } finally {
      // Keep the shared seeded forum usable for later runs.
      execSync(
        `supabase db query --local "UPDATE public.forums SET archived_at = NULL, banner_image_asset_id = NULL WHERE id = '${forumId}'"`,
        { encoding: 'utf8', stdio: 'pipe' }
      );
      execSync(
        `supabase db query --local "UPDATE public.forum_comments SET deleted_at = now() WHERE post_id IN (SELECT id FROM public.forum_posts WHERE forum_id = '${forumId}' AND title = 'Archive cleanup contract') AND deleted_at IS NULL"`,
        { encoding: 'utf8', stdio: 'pipe' }
      );
      execSync(
        `supabase db query --local "UPDATE public.forum_posts SET deleted_at = now() WHERE forum_id = '${forumId}' AND title = 'Archive cleanup contract' AND deleted_at IS NULL"`,
        { encoding: 'utf8', stdio: 'pipe' }
      );
      execSync(
        `supabase db query --local "DELETE FROM private.platform_admins WHERE user_id = '${userAId}'"`,
        { encoding: 'utf8', stdio: 'pipe' }
      );
    }
  });
});
