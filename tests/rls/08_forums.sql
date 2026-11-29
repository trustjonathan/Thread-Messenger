-- Test 08: Forums Security and Workflow
-- Verifies admin-only creation/archiving/promotion, RPC-only writes, membership
-- rules, soft deletes, hidden-author filtering, report snapshots, rate limits,
-- and the anon preview contract.

BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('11111111-1111-1111-1111-111111111111', 'forum_a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'forum_b@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'forum_c@test.local'),
  ('44444444-4444-4444-4444-444444444444', 'forum_d@test.local');

-- User A is the only platform admin. private.platform_admins is intentionally
-- seeded empty by the migration, so tests add the admin explicitly.
INSERT INTO private.platform_admins (user_id) VALUES ('11111111-1111-1111-1111-111111111111');

-- 1. Idempotent seed check.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.forums
  WHERE slug IN ('development', 'coding', 'cooking', 'studying', 'agriculture', 'kabale-university', 'thread-builders');
  IF v_count <> 7 THEN
    RAISE EXCEPTION 'TEST FAILED: expected 7 seeded forums, found %', v_count;
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

-- 2. Only platform admins can create forums.
SELECT set_config(
  'app.forum_id',
  public.create_forum('test-forum', 'Test Forum', 'A forum for SQL security tests.')::text,
  true
);

SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
BEGIN
  PERFORM public.create_forum('denied-forum', 'Denied Forum', 'Non-admin attempt.');
  RAISE EXCEPTION 'TEST FAILED: non-admin created a forum';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
    RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

-- Add User B as a direct member (no client RPC exists for adding members).
RESET ROLE;
INSERT INTO public.forum_members (forum_id, user_id, role)
VALUES (current_setting('app.forum_id')::uuid, '22222222-2222-2222-2222-222222222222', 'member');
SET LOCAL ROLE authenticated;

-- 3. Direct writes to forum tables are rejected for authenticated callers.
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
BEGIN
  BEGIN
    INSERT INTO public.forum_posts (forum_id, author_id, title, body)
    VALUES (current_setting('app.forum_id')::uuid, '22222222-2222-2222-2222-222222222222', 'Direct', 'Direct insert');
    RAISE EXCEPTION 'TEST FAILED: direct post insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.forums SET description = 'Direct update' WHERE id = current_setting('app.forum_id')::uuid;
    RAISE EXCEPTION 'TEST FAILED: direct forum update succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.forum_members WHERE user_id = '22222222-2222-2222-2222-222222222222';
    RAISE EXCEPTION 'TEST FAILED: direct membership delete succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.forum_reports (reporter_id, kind, target_id, forum_id, text_snapshot, author_id_snapshot, reason)
    VALUES ('22222222-2222-2222-2222-222222222222', 'post', gen_random_uuid(), current_setting('app.forum_id')::uuid, 'Snapshot', '22222222-2222-2222-2222-222222222222', 'Direct report');
    RAISE EXCEPTION 'TEST FAILED: direct report insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 4. A stranger cannot post or comment, and can join through the RPC.
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.create_post(current_setting('app.forum_id')::uuid, 'Stranger post', 'Stranger body');
    RAISE EXCEPTION 'TEST FAILED: non-member created a post';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
END $$;
SELECT public.join_forum(current_setting('app.forum_id')::uuid);

-- 5. Owner and member posts/comments.
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT set_config(
  'app.a_post_id',
  p.id::text,
  true
)
FROM public.create_post(current_setting('app.forum_id')::uuid, 'Post from A', 'Body from A') AS p;

SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
SELECT set_config(
  'app.b_post_id',
  p.id::text,
  true
)
FROM public.create_post(current_setting('app.forum_id')::uuid, 'Post from B', 'Body from B') AS p;
SELECT set_config(
  'app.b_comment_id',
  c.id::text,
  true
)
FROM public.create_comment(current_setting('app.a_post_id')::uuid, 'Comment from B') AS c;
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT set_config(
  'app.a_comment_id',
  c.id::text,
  true
)
FROM public.create_comment(current_setting('app.b_post_id')::uuid, 'Comment from A') AS c;

-- 5b. Author presentation fields are joined from profiles without exposing other fields.
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
DO $$
DECLARE
  v_display_name text;
  v_username text;
  v_avatar_seed text;
BEGIN
  SELECT author_display_name, author_username, author_avatar_seed
  INTO v_display_name, v_username, v_avatar_seed
  FROM public.list_posts(current_setting('app.forum_id')::uuid)
  WHERE id = current_setting('app.a_post_id')::uuid;

  IF v_display_name IS NULL OR v_username IS NULL THEN
    RAISE EXCEPTION 'TEST FAILED: visible author display fields are missing';
  END IF;
  IF v_avatar_seed IS NOT NULL THEN
    RAISE EXCEPTION 'TEST FAILED: unexpected avatar seed on seeded profile';
  END IF;
END $$;

-- 6. Non-member cannot comment.
SELECT set_config('request.jwt.claims', '{"sub": "44444444-4444-4444-4444-444444444444", "role": "authenticated"}', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.create_comment(current_setting('app.a_post_id')::uuid, 'Stranger comment');
    RAISE EXCEPTION 'TEST FAILED: non-member created a comment';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
END $$;

-- 7. Blocked authors are hidden in both directions.
RESET ROLE;
INSERT INTO public.blocks (blocker_id, blocked_id)
VALUES ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.list_posts(current_setting('app.forum_id')::uuid)
  WHERE id = current_setting('app.b_post_id')::uuid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocker can see blocked author post';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.list_comments(current_setting('app.a_post_id')::uuid)
  WHERE id = current_setting('app.b_comment_id')::uuid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocker can see blocked author comment';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.list_posts(current_setting('app.forum_id')::uuid)
  WHERE id = current_setting('app.a_post_id')::uuid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocked user can see blocker post';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.list_comments(current_setting('app.b_post_id')::uuid)
  WHERE id = current_setting('app.a_comment_id')::uuid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocked user can see blocker comment';
  END IF;
END $$;

RESET ROLE;
DELETE FROM public.blocks
WHERE blocker_id = '11111111-1111-1111-1111-111111111111'
  AND blocked_id = '22222222-2222-2222-2222-222222222222';
SET LOCAL ROLE authenticated;

-- 8. Report snapshots survive soft deletion of the target.
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT set_config(
  'app.report_id',
  public.report_content(
    'post',
    current_setting('app.b_post_id')::uuid,
    current_setting('app.forum_id')::uuid,
    'Spam'
  )::text,
  true
);

SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
SELECT public.delete_post(current_setting('app.b_post_id')::uuid);

SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
DO $$
DECLARE
  v_snapshot text;
BEGIN
  SELECT text_snapshot INTO v_snapshot
  FROM public.forum_reports
  WHERE id = current_setting('app.report_id')::uuid;
  IF v_snapshot IS DISTINCT FROM 'Body from B' THEN
    RAISE EXCEPTION 'TEST FAILED: report snapshot did not survive deletion';
  END IF;
END $$;

-- 9. Leave/rejoin semantics and member_count accuracy.
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
SELECT public.leave_forum(current_setting('app.forum_id')::uuid);
DO $$
BEGIN
  BEGIN
    PERFORM public.create_post(current_setting('app.forum_id')::uuid, 'Left member', 'Should fail');
    RAISE EXCEPTION 'TEST FAILED: left member created a post';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
END $$;
SELECT public.join_forum(current_setting('app.forum_id')::uuid);

SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
DO $$
DECLARE
  v_count bigint;
BEGIN
  SELECT member_count INTO v_count
  FROM public.get_forum('test-forum');
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'TEST FAILED: expected 3 active members, got %', v_count;
  END IF;
END $$;

-- 10. Bans cannot be bypassed by leave/rejoin.
SELECT public.ban_forum_member(current_setting('app.forum_id')::uuid, '33333333-3333-3333-3333-333333333333');
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.create_post(current_setting('app.forum_id')::uuid, 'Banned post', 'Should fail');
    RAISE EXCEPTION 'TEST FAILED: banned member created a post';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
  BEGIN
    PERFORM public.join_forum(current_setting('app.forum_id')::uuid);
    RAISE EXCEPTION 'TEST FAILED: banned member rejoined';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
END $$;
SELECT public.leave_forum(current_setting('app.forum_id')::uuid);
DO $$
BEGIN
  BEGIN
    PERFORM public.join_forum(current_setting('app.forum_id')::uuid);
    RAISE EXCEPTION 'TEST FAILED: banned member cleared ban by leaving';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
END $$;

SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT public.unban_forum_member(current_setting('app.forum_id')::uuid, '33333333-3333-3333-3333-333333333333');
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
SELECT public.join_forum(current_setting('app.forum_id')::uuid);

-- 11. Moderator role is not restored after leaving and rejoining.
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT public.promote_forum_moderator(current_setting('app.forum_id')::uuid, '33333333-3333-3333-3333-333333333333');
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
SELECT public.leave_forum(current_setting('app.forum_id')::uuid);
SELECT public.join_forum(current_setting('app.forum_id')::uuid);
RESET ROLE;
DO $$
DECLARE
  v_role text;
BEGIN
  SELECT role INTO v_role
  FROM public.forum_members
  WHERE forum_id = current_setting('app.forum_id')::uuid
    AND user_id = '33333333-3333-3333-3333-333333333333';
  IF v_role <> 'member' THEN
    RAISE EXCEPTION 'TEST FAILED: expected role member after rejoin, got %', v_role;
  END IF;
END $$;
SET LOCAL ROLE authenticated;

-- 12. Delete authorization: plain members cannot delete another author's post.
DO $$
BEGIN
  BEGIN
    PERFORM public.delete_post(current_setting('app.a_post_id')::uuid);
    RAISE EXCEPTION 'TEST FAILED: plain member deleted another author post';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED but got %', SQLERRM;
    END IF;
  END;
END $$;

-- 13. Post rate limit is 5 per hour per caller/forum (B already has 1 post).
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE
  i int;
BEGIN
  FOR i IN 1..4 LOOP
    PERFORM public.create_post(current_setting('app.forum_id')::uuid, 'Rate post ' || i, 'Rate body ' || i);
  END LOOP;
  BEGIN
    PERFORM public.create_post(current_setting('app.forum_id')::uuid, 'Rate post 6', 'Should fail');
    RAISE EXCEPTION 'TEST FAILED: sixth post succeeded past rate limit';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%RATE_LIMITED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected RATE_LIMITED but got %', SQLERRM;
    END IF;
  END;
END $$;

-- 14. Archive hides the forum and its preview with a generic error.
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT public.archive_forum(current_setting('app.forum_id')::uuid);

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role": "anon"}', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.get_forum_preview('test-forum');
    RAISE EXCEPTION 'TEST FAILED: archived forum preview was available';
  EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%FORUM_UNAVAILABLE%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected FORUM_UNAVAILABLE but got %', SQLERRM;
    END IF;
  END;
END $$;

-- 15. Anon preview exposes exactly four fields.
DO $$
DECLARE
  v_preview jsonb;
  v_field_count int;
BEGIN
  SELECT to_jsonb(p) INTO v_preview FROM public.get_forum_preview('development') p;
  SELECT count(*) INTO v_field_count FROM jsonb_object_keys(v_preview);
  IF v_field_count <> 4 THEN
    RAISE EXCEPTION 'TEST FAILED: preview returned % fields', v_field_count;
  END IF;
  IF NOT (v_preview ?& ARRAY['name', 'slug', 'description', 'member_count']) THEN
    RAISE EXCEPTION 'TEST FAILED: preview keys were %', v_preview;
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
