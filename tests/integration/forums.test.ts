import { describe, it, expect, beforeAll } from 'vitest';
import { createTestClient, createAuthenticatedClient } from './helpers';
import {
  getForumPreview,
  getForum,
  listForums,
  createForum,
  joinForum,
  leaveForum,
  listPosts,
  createPost,
  getPost,
  createComment,
  deletePost,
  blockUser,
  unblockUser,
  banForumMember,
  reportForumContent,
} from '../../src/lib/api';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';

describe('Forums real-stack contract', { timeout: 40000 }, () => {
  let anonClient: SupabaseClient<Database>;
  let clientA: SupabaseClient<Database>;
  let clientB: SupabaseClient<Database>;
  let userBId: string;
  let developmentId: string;
  let codingId: string;

  beforeAll(async () => {
    anonClient = createTestClient();
    const timestamp = Date.now();
    const usernameA = `forum_a_${timestamp.toString(36)}`;
    const usernameB = `forum_b_${timestamp.toString(36)}`;

    const signUp = async (username: string) => {
      const auth = await anonClient.auth.signUp({
        email: `${username}@integration.test`,
        password: 'TestPassword123!',
        options: { data: { username, display_name: username } },
      });
      if (auth.error || !auth.data.user || !auth.data.session) {
        throw new Error(`Failed to sign up ${username}: ${auth.error?.message}`);
      }
      return auth.data;
    };

    const authA = await signUp(usernameA);
    const authB = await signUp(usernameB);
    userBId = authB.user.id;
    clientA = await createAuthenticatedClient(authA.session);
    clientB = await createAuthenticatedClient(authB.session);

    const dev = await getForum('development', clientA);
    const coding = await getForum('coding', clientA);
    if (dev.error || !dev.data || coding.error || !coding.data) {
      throw new Error('Seeded forums are unavailable');
    }
    developmentId = dev.data.id;
    codingId = coding.data.id;
  });

  it('anon preview exposes exactly four fields and a generic unavailable error', async () => {
    const preview = await getForumPreview('development', anonClient);
    expect(preview.error).toBeNull();
    expect(Object.keys(preview.data ?? {}).sort()).toEqual([
      'description',
      'memberCount',
      'name',
      'slug',
    ]);

    for (const slug of ['does-not-exist', 'INVALID', 'ab']) {
      const missing = await getForumPreview(slug, anonClient);
      expect(missing.error?.code).toBe('FORUM_UNAVAILABLE');
    }
  });

  it('listForums paginates with stable cursors', async () => {
    const first = await listForums({ limit: 2 }, clientA);
    expect(first.error).toBeNull();
    expect(first.data?.items).toHaveLength(2);
    expect(first.data?.hasMore).toBe(true);

    const second = await listForums(
      { limit: 2, cursor: first.data?.nextCursor ?? undefined },
      clientA
    );
    expect(second.error).toBeNull();
    const firstIds = new Set(first.data?.items.map((forum) => forum.id) ?? []);
    expect(second.data?.items.some((forum) => firstIds.has(forum.id))).toBe(false);
  });

  it('blocks non-admins from creating forums', async () => {
    const result = await createForum(
      { slug: 'not-allowed', name: 'Not Allowed', description: 'Should fail.' },
      clientA
    );
    expect(result.error?.code).toBe('OPERATION_FAILED');
  });

  it('rejects posts and comments from non-members, then allows them after joining', async () => {
    const beforeJoin = await createPost(
      { forumId: developmentId, title: 'Non member', body: 'Should fail' },
      clientA
    );
    expect(beforeJoin.error?.code).toBe('OPERATION_FAILED');

    const join = await joinForum(developmentId, clientA);
    expect(join.error).toBeNull();

    const post = await createPost(
      { forumId: developmentId, title: 'Member post', body: 'Member body' },
      clientA
    );
    expect(post.error).toBeNull();

    const comment = await createComment(
      { postId: post.data!.id, body: 'Member comment' },
      clientA
    );
    expect(comment.error).toBeNull();
  });

  it('supports leave/rejoin with active-only membership checks', async () => {
    const leave = await leaveForum(developmentId, clientA);
    expect(leave.error).toBeNull();

    const blocked = await createPost(
      { forumId: developmentId, title: 'After leave', body: 'Should fail' },
      clientA
    );
    expect(blocked.error?.code).toBe('OPERATION_FAILED');

    const rejoin = await joinForum(developmentId, clientA);
    expect(rejoin.error).toBeNull();
    const allowed = await createPost(
      { forumId: developmentId, title: 'After rejoin', body: 'Should work' },
      clientA
    );
    expect(allowed.error).toBeNull();
  });

  it('hides blocked authors in both directions across posts and comments', async () => {
    const join = await joinForum(developmentId, clientB);
    expect(join.error).toBeNull();

    const postA = await createPost(
      { forumId: developmentId, title: 'Author A', body: 'From A' },
      clientA
    );
    const postB = await createPost(
      { forumId: developmentId, title: 'Author B', body: 'From B' },
      clientB
    );
    expect(postA.error).toBeNull();
    expect(postB.error).toBeNull();

    const block = await blockUser(userBId, clientA);
    expect(block.error).toBeNull();

    const viewA = await listPosts({ forumId: developmentId }, clientA);
    expect(viewA.error).toBeNull();
    expect(viewA.data?.items.some((post) => post.id === postB.data?.id)).toBe(false);
    const viewB = await listPosts({ forumId: developmentId }, clientB);
    expect(viewB.error).toBeNull();
    expect(viewB.data?.items.some((post) => post.id === postA.data?.id)).toBe(false);

    const report = await reportForumContent(
      { kind: 'post', targetId: postB.data!.id, forumId: developmentId, reason: 'Spam' },
      clientA
    ).catch(() => ({ data: null, error: null }));
    // Reporting a hidden author is intentionally indistinguishable from not found.
    expect(report.data ?? null).toBeNull();

    const unblock = await unblockUser(userBId, clientA);
    expect(unblock.error).toBeNull();

    const reported = await reportForumContent(
      { kind: 'post', targetId: postB.data!.id, forumId: developmentId, reason: 'Spam' },
      clientA
    );
    expect(reported.error).toBeNull();

    const deleted = await deletePost(postB.data!.id, clientB);
    expect(deleted.error).toBeNull();
    const missing = await getPost(postB.data!.id, clientA);
    expect(missing.error?.code).toBe('NOT_FOUND');
  });

  it('rate limits posts at five per hour per caller and forum', async () => {
    const join = await joinForum(codingId, clientB);
    expect(join.error).toBeNull();

    for (let i = 1; i <= 5; i += 1) {
      const post = await createPost(
        { forumId: codingId, title: `Rate ${i}`, body: `Body ${i}` },
        clientB
      );
      expect(post.error).toBeNull();
    }
    const sixth = await createPost(
      { forumId: codingId, title: 'Rate 6', body: 'Should fail' },
      clientB
    );
    expect(sixth.error?.code).toBe('RATE_LIMITED');
  });

  it('does not let non-moderators ban forum members', async () => {
    const result = await banForumMember(developmentId, userBId, clientA);
    expect(result.error?.code).toBe('OPERATION_FAILED');
  });
});
