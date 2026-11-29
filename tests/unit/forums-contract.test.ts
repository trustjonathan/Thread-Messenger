import { describe, it, expect } from 'vitest';
import {
  getForumPreview,
  getForumBannerImage,
  getPublicForumBannerUrls,
  listForums,
  getForum,
  createForum,
  archiveForum,
  promoteForumModerator,
  setForumBanner,
  joinForum,
  leaveForum,
  listPosts,
  getPost,
  createPost,
  createComment,
  listComments,
  deletePost,
  blockUser,
  unblockUser,
  reportForumContent,
  resolveReport,
  finalizeImageUpload,
  prepareImageUpload,
  uploadImageObject,
} from '../../src/lib/api.mock';
import { mapError } from '../../src/lib/api';

const DEVELOPMENT_ID = 'forum-development';
const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';

describe('forums contract (mock parity)', () => {
  it('preview returns exactly four fields and a generic unavailable error', async () => {
    const preview = await getForumPreview('development');
    expect(preview.error).toBeNull();
    expect(Object.keys(preview.data ?? {}).sort()).toEqual([
      'description',
      'memberCount',
      'name',
      'slug',
    ]);

    for (const slug of ['not-a-seeded-forum', 'INVALID', 'ab']) {
      const missing = await getForumPreview(slug);
      expect(missing.error?.code).toBe('FORUM_UNAVAILABLE');
    }
  });

  it('paginates forums with stable cursors', async () => {
    const first = await listForums({ limit: 2 });
    expect(first.error).toBeNull();
    expect(first.data?.items).toHaveLength(2);
    expect(first.data?.hasMore).toBe(true);

    const second = await listForums({ limit: 2, cursor: first.data?.nextCursor ?? undefined });
    const firstIds = new Set(first.data?.items.map((forum) => forum.id) ?? []);
    expect(second.error).toBeNull();
    expect(second.data?.items.some((forum) => firstIds.has(forum.id))).toBe(false);
  });

  it('rejects posts from non-members', async () => {
    const post = await createPost({ forumId: 'forum-cooking', title: 'Nope', body: 'Nope' });
    expect(post.error?.code).toBe('OPERATION_FAILED');
  });

  it('hides authors blocked in both directions from post and comment lists', async () => {
    const before = await listPosts({ forumId: DEVELOPMENT_ID });
    const ids = before.data?.items.map((post) => post.id) ?? [];
    expect(ids).toContain('forum-post-current');
    expect(ids).not.toContain('forum-post-charlie');

    await blockUser('22222222-2222-2222-2222-222222222222');
    const afterBlock = await listPosts({ forumId: DEVELOPMENT_ID });
    expect(afterBlock.data?.items.map((post) => post.id)).not.toContain('forum-post-alice');

    const comments = await listCommentsForSeededPost();
    expect(comments).not.toContain('forum-comment-alice');

    await unblockUser('22222222-2222-2222-2222-222222222222');
    const afterUnblock = await listPosts({ forumId: DEVELOPMENT_ID });
    expect(afterUnblock.data?.items.map((post) => post.id)).toContain('forum-post-alice');
  });

  it('exposes only the three author display fields on posts and comments', async () => {
    const posts = await listPosts({ forumId: DEVELOPMENT_ID });
    const alicePost = posts.data?.items.find((post) => post.id === 'forum-post-alice');
    expect(alicePost?.authorDisplayName).toBe('Alice Smith');
    expect(alicePost?.authorUsername).toBe('alice');
    expect(alicePost?.authorAvatarSeed).toBe('basil');
    expect(Object.keys(alicePost ?? {}).sort()).toEqual([
      'authorAvatarAssetId',
      'authorAvatarSeed',
      'authorDisplayName',
      'authorId',
      'authorUsername',
      'body',
      'commentCount',
      'createdAt',
      'deletedAt',
      'editedAt',
      'forumId',
      'id',
      'imageAssetId',
      'title',
    ]);

    const single = await getPost('forum-post-alice');
    expect(single.data?.authorUsername).toBe('alice');
    expect(Object.keys(single.data ?? {}).sort()).toEqual(Object.keys(alicePost ?? {}).sort());

    const comments = await listComments({ postId: 'forum-post-current' });
    const aliceComment = comments.data?.items.find(
      (comment) => comment.id === 'forum-comment-alice'
    );
    expect(aliceComment?.authorDisplayName).toBe('Alice Smith');
    expect(aliceComment?.authorUsername).toBe('alice');
    expect(aliceComment?.authorAvatarSeed).toBe('basil');
    expect(Object.keys(aliceComment ?? {}).sort()).toEqual([
      'authorAvatarAssetId',
      'authorAvatarSeed',
      'authorDisplayName',
      'authorId',
      'authorUsername',
      'body',
      'createdAt',
      'deletedAt',
      'id',
      'imageAssetId',
      'postId',
    ]);
  });

  it('creates an admin-owned forum, blocks owner leave, and hides archived previews', async () => {
    const created = await createForum({
      slug: 'unit-forum',
      name: 'Unit Forum',
      description: 'Created in the mock contract test.',
    });
    expect(created.error).toBeNull();

    const leave = await leaveForum(created.data!);
    expect(leave.error?.code).toBe('OPERATION_FAILED');

    const beforeArchive = await getForumPreview('unit-forum');
    expect(beforeArchive.data?.name).toBe('Unit Forum');

    const archive = await archiveForum(created.data!);
    expect(archive.error).toBeNull();

    const afterArchive = await getForumPreview('unit-forum');
    expect(afterArchive.error?.code).toBe('FORUM_UNAVAILABLE');
  });

  it('supports leave/rejoin with active-only membership checks', async () => {
    const forum = await getForum('development');
    expect(forum.error).toBeNull();

    const leave = await leaveForum(DEVELOPMENT_ID);
    expect(leave.error).toBeNull();

    const blocked = await createPost({
      forumId: DEVELOPMENT_ID,
      title: 'After leaving',
      body: 'Should fail',
    });
    expect(blocked.error?.code).toBe('OPERATION_FAILED');

    const blockedComment = await createComment({
      postId: 'forum-post-current',
      body: 'Should fail',
    });
    expect(blockedComment.error?.code).toBe('OPERATION_FAILED');

    const rejoin = await joinForum(DEVELOPMENT_ID);
    expect(rejoin.error).toBeNull();

    const allowed = await createPost({
      forumId: DEVELOPMENT_ID,
      title: 'After rejoining',
      body: 'Should work',
    });
    expect(allowed.error).toBeNull();
    expect(allowed.data?.authorDisplayName).toBe('Current User');
    expect(allowed.data?.authorUsername).toBe('current_user');
    expect(allowed.data?.authorAvatarSeed).toBe('moss');
  });

  it('keeps report records usable after the target is soft deleted', async () => {
    const target = await createPost({
      forumId: DEVELOPMENT_ID,
      title: 'Report target',
      body: 'Report snapshot body',
    });
    expect(target.error).toBeNull();

    const report = await reportForumContent({
      kind: 'post',
      targetId: target.data!.id,
      forumId: DEVELOPMENT_ID,
      reason: 'Spam',
    });
    expect(report.error).toBeNull();

    const deleted = await deletePost(target.data!.id);
    expect(deleted.error).toBeNull();

    const resolved = await resolveReport(report.data!, 'actioned');
    expect(resolved.error).toBeNull();
  });

  it('rate limits posts per forum at five per hour', async () => {
    const join = await joinForum('forum-coding');
    expect(join.error).toBeNull();

    for (let i = 1; i <= 5; i += 1) {
      const post = await createPost({
        forumId: 'forum-coding',
        title: `Mock rate ${i}`,
        body: `Body ${i}`,
      });
      expect(post.error).toBeNull();
    }

    const sixth = await createPost({
      forumId: 'forum-coding',
      title: 'Mock rate 6',
      body: 'Should fail',
    });
    expect(sixth.error?.code).toBe('RATE_LIMITED');
  });

  it('rate limits anonymous previews at 30 per ten minutes', async () => {
    for (let i = 0; i < 30; i += 1) {
      const preview = await getForumPreview('cooking');
      expect(preview.error).toBeNull();
    }
    const extra = await getForumPreview('cooking');
    expect(extra.error?.code).toBe('RATE_LIMITED');
  });

  it('exposes banner and attachment asset ids without widening forum payloads', async () => {
    const listed = await listForums({ limit: 1 });
    expect(Object.keys(listed.data?.items[0] ?? {}).sort()).toEqual([
      'bannerImageAssetId',
      'canManageBanner',
      'createdAt',
      'description',
      'id',
      'isMember',
      'memberCount',
      'name',
      'slug',
    ]);

    expect((await getForumBannerImage('development')).data?.assetId).toBeNull();

    const promoted = await promoteForumModerator(DEVELOPMENT_ID, CURRENT_USER_ID);
    expect(promoted.error).toBeNull();
    expect((await getForum('development')).data?.canManageBanner).toBe(true);

    const prepared = await prepareImageUpload({
      bucket: 'forum-images',
      mimeType: 'image/png',
      sizeBytes: 1024,
      scopeId: DEVELOPMENT_ID,
    });
    expect(prepared.error).toBeNull();
    const bytes = new Uint8Array([137, 80, 78, 71]);
    await uploadImageObject({
      prepared: prepared.data!,
      file: {
        type: 'image/png',
        arrayBuffer: async () => bytes.buffer,
      } as File,
    });
    await finalizeImageUpload(prepared.data!.assetId);

    const banner = await setForumBanner(DEVELOPMENT_ID, prepared.data!.assetId);
    expect(banner.error).toBeNull();
    expect((await getForumBannerImage('development')).data?.assetId).toBe(
      prepared.data!.assetId
    );
    expect(
      (await getPublicForumBannerUrls([prepared.data!.assetId])).data?.map((item) => item.id)
    ).toEqual([prepared.data!.assetId]);

    const post = await createPost({
      forumId: DEVELOPMENT_ID,
      title: 'Image post',
      body: 'Has an attachment.',
      imageAssetId: prepared.data!.assetId,
    });
    expect(post.error).toBeNull();
    expect(post.data?.imageAssetId).toBe(prepared.data!.assetId);

    const comment = await createComment({
      postId: post.data!.id,
      body: 'Image reply',
      imageAssetId: prepared.data!.assetId,
    });
    expect(comment.error).toBeNull();
    expect(comment.data?.imageAssetId).toBe(prepared.data!.assetId);
  });

  it('maps forum errors without leaking internals', () => {
    expect(mapError({ message: 'FORUM_UNAVAILABLE' }).code).toBe('FORUM_UNAVAILABLE');
    expect(mapError({ message: 'NOT_FOUND' }).code).toBe('NOT_FOUND');
    expect(mapError({ message: 'OPERATION_FAILED: user is banned' }).message).toBe(
      'The requested operation could not be completed.'
    );
  });
});

async function listCommentsForSeededPost(): Promise<string[]> {
  const { listComments } = await import('../../src/lib/api.mock');
  const result = await listComments({ postId: 'forum-post-current' });
  return result.data?.items.map((comment) => comment.id) ?? [];
}
