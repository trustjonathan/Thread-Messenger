-- Test 11: Storage RPC and storage.objects policy behaviour
-- Verifies scoped uploads, no client listing, visibility rules, admin budget
-- gating, report creation, and idempotent cleanup on the local database.

BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('11111111-1111-1111-1111-111111111111', 'storage_a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'storage_b@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'storage_c@test.local'),
  ('66666666-6666-6666-6666-666666666666', 'storage_d@test.local'),
  ('77777777-7777-7777-7777-777777777777', 'storage_e@test.local');

-- A and B share a direct conversation; C is a stranger.
INSERT INTO public.conversations (id, kind)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'direct');
INSERT INTO public.conversation_members (conversation_id, user_id, role)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'member'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'member');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

-- 1. Direct metadata writes are rejected; prepare_image_upload is the only path.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.image_assets (bucket, kind, owner_id, storage_path, mime_type, size_bytes)
    VALUES ('avatars', 'avatar', '11111111-1111-1111-1111-111111111111', 'direct/path.png', 'image/png', 100);
    RAISE EXCEPTION 'TEST FAILED: direct image_assets insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.image_reports (asset_id, reporter_id, reason, expires_at)
    VALUES (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', 'Direct', now() + interval '1 day');
    RAISE EXCEPTION 'TEST FAILED: direct image_reports insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT
  set_config('app.avatar_asset_id', p.asset_id::text, true),
  set_config('app.avatar_path', p.path, true)
FROM public.prepare_image_upload('avatars', 'image/png', 100, NULL) AS p;

DO $$
DECLARE
  v_blocked boolean;
BEGIN
  BEGIN
    INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
    VALUES (
      gen_random_uuid(),
      'avatars',
      '22222222-2222-2222-2222-222222222222/not-owned.png',
      '11111111-1111-1111-1111-111111111111',
      jsonb_build_object('size', 100, 'mimetype', 'image/png')
    );
    SELECT true INTO v_blocked;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := false;
  END;
  IF v_blocked THEN
    RAISE EXCEPTION 'TEST FAILED: upload to another user''s path succeeded';
  END IF;
END $$;

-- The matching pending asset makes this scoped insert legal.
INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
VALUES (
  gen_random_uuid(),
  'avatars',
  current_setting('app.avatar_path'),
  '11111111-1111-1111-1111-111111111111',
  jsonb_build_object('size', 100, 'mimetype', 'image/png')
);

SELECT public.finalize_image_upload(current_setting('app.avatar_asset_id')::uuid);

-- 2. No client can list or read storage.objects directly.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM storage.objects
  WHERE bucket_id = 'avatars'
    AND name = current_setting('app.avatar_path');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: authenticated client listed a private object';
  END IF;
END $$;

-- 3. Authorized reads follow profile visibility (conversation + no block).
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: owner cannot authorize own avatar';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: conversation peer cannot authorize avatar';
  END IF;
END $$;

RESET ROLE;
INSERT INTO public.blocks (blocker_id, blocked_id)
VALUES ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocked peer can still authorize avatar';
  END IF;
END $$;

RESET ROLE;
DELETE FROM public.blocks
WHERE blocker_id = '11111111-1111-1111-1111-111111111111'
  AND blocked_id = '22222222-2222-2222-2222-222222222222';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: stranger can authorize avatar';
  END IF;
END $$;

-- 4. Budget usage is admin-only and fails generically for non-admins.
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_storage_usage();
    RAISE EXCEPTION 'TEST FAILED: non-admin read storage usage';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected generic budget failure, got %', SQLERRM;
    END IF;
  END;
END $$;

RESET ROLE;
INSERT INTO private.platform_admins (user_id)
VALUES ('22222222-2222-2222-2222-222222222222');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE
  v_refusal bigint;
  v_enabled boolean;
BEGIN
  SELECT refusal_bytes, images_enabled INTO v_refusal, v_enabled
  FROM public.get_storage_usage();
  IF v_refusal <> 858993459 OR NOT v_enabled THEN
    RAISE EXCEPTION 'TEST FAILED: unexpected admin budget response';
  END IF;
END $$;

-- 5. Reports are RPC-only and cleanup confirmation is idempotent.
SELECT set_config('app.report_id', public.report_image(current_setting('app.avatar_asset_id')::uuid, 'Spam')::text, true);
RESET ROLE;
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.image_reports
  WHERE id = current_setting('app.report_id')::uuid
    AND snapshot_path IS NULL
    AND expires_at > now() + interval '29 days';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: report snapshot window is not 30 days';
  END IF;
END $$;

-- The service-role image-guard normally copies the file and attaches this path.
SELECT public.attach_image_report_snapshot(
  current_setting('app.report_id')::uuid,
  'quarantine/' || current_setting('app.report_id') || '/' || current_setting('app.avatar_asset_id') || '.jpg'
);

SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_first int;
  v_second int;
BEGIN
  SELECT count(*) INTO v_first
  FROM public.confirm_image_cleanup(
    ARRAY[current_setting('app.avatar_asset_id')::uuid],
    ARRAY[current_setting('app.report_id')::uuid]
  );
  SELECT count(*) INTO v_second
  FROM public.confirm_image_cleanup(
    ARRAY[current_setting('app.avatar_asset_id')::uuid],
    ARRAY[current_setting('app.report_id')::uuid]
  );
  IF v_first <> 2 OR v_second <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: cleanup is not idempotent (% then %)', v_first, v_second;
  END IF;
END $$;

-- 6. Per-object visibility gates used by image-guard sign and replaceAvatar.
-- B is no longer an admin here; admin status was only needed for section 5.
RESET ROLE;
DELETE FROM private.platform_admins
WHERE user_id = '22222222-2222-2222-2222-222222222222';

INSERT INTO public.forums (id, slug, name, description, created_by)
VALUES (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'storage-access-test',
  'Storage Access Test',
  'Per-object image authorization test forum.',
  '11111111-1111-1111-1111-111111111111'
);
INSERT INTO public.forum_members (forum_id, user_id, role) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'member'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'member'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '77777777-7777-7777-7777-777777777777', 'member');

-- C is not in A's conversation; a shared active forum alone grants avatar access.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: active forum co-member cannot authorize avatar';
  END IF;
END $$;

RESET ROLE;
UPDATE public.forum_members
SET banned_at = now()
WHERE forum_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  AND user_id = '33333333-3333-3333-3333-333333333333';
UPDATE public.forum_members
SET left_at = now()
WHERE forum_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  AND user_id = '77777777-7777-7777-7777-777777777777';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: banned forum member can authorize avatar';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "77777777-7777-7777-7777-777777777777", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: left forum member can authorize avatar';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "66666666-6666-6666-6666-666666666666", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: non-member stranger can authorize avatar';
  END IF;
END $$;

RESET ROLE;
INSERT INTO private.platform_admins (user_id)
VALUES ('66666666-6666-6666-6666-666666666666');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "66666666-6666-6666-6666-666666666666", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: platform admin bypasses avatar visibility';
  END IF;
END $$;
RESET ROLE;
DELETE FROM private.platform_admins
WHERE user_id = '66666666-6666-6666-6666-666666666666';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

SELECT
  set_config('app.forum_asset_id', p.asset_id::text, true),
  set_config('app.forum_path', p.path, true)
FROM public.prepare_image_upload(
  'forum-images',
  'image/png',
  100,
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
) AS p;

INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
VALUES (
  gen_random_uuid(),
  'forum-images',
  current_setting('app.forum_path'),
  '11111111-1111-1111-1111-111111111111',
  jsonb_build_object('size', 100, 'mimetype', 'image/png')
);
SELECT public.finalize_image_upload(current_setting('app.forum_asset_id')::uuid);

SELECT
  set_config('app.chat_asset_id', p.asset_id::text, true),
  set_config('app.chat_path', p.path, true)
FROM public.prepare_image_upload(
  'chat-media',
  'image/png',
  100,
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
) AS p;

INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
VALUES (
  gen_random_uuid(),
  'chat-media',
  current_setting('app.chat_path'),
  '11111111-1111-1111-1111-111111111111',
  jsonb_build_object('size', 100, 'mimetype', 'image/png')
);
SELECT public.finalize_image_upload(current_setting('app.chat_asset_id')::uuid);

-- A group conversation with A as the sender, B as the viewer, and C as a
-- bystander. Group media must not be hidden by a block with C.
RESET ROLE;
INSERT INTO public.conversations (id, kind, title)
VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'group', 'Storage group test');
INSERT INTO public.conversation_members (conversation_id, user_id, role)
VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', 'member'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'member'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '33333333-3333-3333-3333-333333333333', 'member');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
SELECT
  set_config('app.group_chat_asset_id', p.asset_id::text, true),
  set_config('app.group_chat_path', p.path, true)
FROM public.prepare_image_upload(
  'chat-media',
  'image/png',
  100,
  'cccccccc-cccc-cccc-cccc-cccccccccccc'
) AS p;

INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
VALUES (
  gen_random_uuid(),
  'chat-media',
  current_setting('app.group_chat_path'),
  '11111111-1111-1111-1111-111111111111',
  jsonb_build_object('size', 100, 'mimetype', 'image/png')
);
SELECT public.finalize_image_upload(current_setting('app.group_chat_asset_id')::uuid);

SELECT
  set_config('app.replace_avatar_asset_id', p.asset_id::text, true),
  set_config('app.replace_avatar_path', p.path, true)
FROM public.prepare_image_upload('avatars', 'image/png', 100, NULL) AS p;

INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
VALUES (
  gen_random_uuid(),
  'avatars',
  current_setting('app.replace_avatar_path'),
  '11111111-1111-1111-1111-111111111111',
  jsonb_build_object('size', 100, 'mimetype', 'image/png')
);
SELECT public.finalize_image_upload(current_setting('app.replace_avatar_asset_id')::uuid);

-- A forum member can sign; a non-member and a banned member cannot.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.forum_asset_id')::uuid]);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: active forum member cannot authorize forum image';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "66666666-6666-6666-6666-666666666666", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.forum_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: non-member can authorize forum image';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "77777777-7777-7777-7777-777777777777", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.forum_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: left forum member can authorize forum image';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "66666666-6666-6666-6666-666666666666", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: stranger can authorize another user''s avatar';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.chat_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: non-recipient can authorize chat image';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.forum_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: banned forum member can authorize forum image';
  END IF;
END $$;

-- A chat recipient can sign; after a block neither the avatar nor the chat
-- image may be signed for that peer.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.chat_asset_id')::uuid]);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: chat recipient cannot authorize chat image';
  END IF;
END $$;

-- In a group, a block with a bystander must not hide another member's photo.
RESET ROLE;
INSERT INTO public.blocks (blocker_id, blocked_id)
VALUES ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.group_chat_asset_id')::uuid]);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: group bystander block hides another member''s photo';
  END IF;
END $$;

-- A block with the sender must still hide the sender's photo.
RESET ROLE;
INSERT INTO public.blocks (blocker_id, blocked_id)
VALUES ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.group_chat_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: group sender block does not hide photo';
  END IF;
END $$;

RESET ROLE;
DELETE FROM public.blocks
WHERE (blocker_id = '22222222-2222-2222-2222-222222222222'
       AND blocked_id IN ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333'))
   OR (blocker_id = '33333333-3333-3333-3333-333333333333'
       AND blocked_id = '22222222-2222-2222-2222-222222222222');

RESET ROLE;
INSERT INTO public.blocks (blocker_id, blocked_id)
VALUES ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.avatar_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocked peer can authorize avatar';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.forum_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocked peer can authorize forum image';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.authorize_image_read(ARRAY[current_setting('app.chat_asset_id')::uuid]);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: blocked peer can authorize chat image';
  END IF;
END $$;

RESET ROLE;
DELETE FROM public.blocks
WHERE blocker_id = '11111111-1111-1111-1111-111111111111'
  AND blocked_id = '22222222-2222-2222-2222-222222222222';

-- replaceAvatar must never accept another user's asset id. The RPC has no
-- path parameter; the path is derived from the authenticated owner's row.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.replace_avatar(current_setting('app.replace_avatar_asset_id')::uuid);
    RAISE EXCEPTION 'TEST FAILED: non-owner replace_avatar succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'TEST FAILED:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%OPERATION_FAILED%' THEN
      RAISE EXCEPTION 'TEST FAILED: expected OPERATION_FAILED, got %', SQLERRM;
    END IF;
  END;
END $$;

RESET ROLE;
DO $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.image_assets
  WHERE id = current_setting('app.replace_avatar_asset_id')::uuid;
  IF v_status <> 'ready' THEN
    RAISE EXCEPTION 'TEST FAILED: non-owner replace_avatar changed the owner''s asset';
  END IF;
END $$;

-- remove_avatar returns only the caller's old paths and is idempotent.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
SELECT
  set_config('app.remove_b_avatar_id', p.asset_id::text, true),
  set_config('app.remove_b_avatar_path', p.path, true)
FROM public.prepare_image_upload('avatars', 'image/png', 100, NULL) AS p;
INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
VALUES (
  gen_random_uuid(),
  'avatars',
  current_setting('app.remove_b_avatar_path'),
  '22222222-2222-2222-2222-222222222222',
  jsonb_build_object('size', 100, 'mimetype', 'image/png')
);
SELECT public.finalize_image_upload(current_setting('app.remove_b_avatar_id')::uuid);

DO $$
DECLARE
  v_count int;
  v_id uuid;
  v_path text;
BEGIN
  SELECT count(*), (array_agg(id))[1], (array_agg(path))[1]
  INTO v_count, v_id, v_path
  FROM public.remove_avatar();
  IF v_count <> 1
     OR v_id <> current_setting('app.remove_b_avatar_id')::uuid
     OR v_path <> current_setting('app.remove_b_avatar_path') THEN
    RAISE EXCEPTION 'TEST FAILED: remove_avatar did not return only caller-owned path';
  END IF;

  SELECT count(*) INTO v_count FROM public.remove_avatar();
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: remove_avatar is not idempotent';
  END IF;
END $$;

RESET ROLE;
DO $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.image_assets
  WHERE id = current_setting('app.avatar_asset_id')::uuid;
  IF v_status <> 'ready' THEN
    RAISE EXCEPTION 'TEST FAILED: removing B avatar changed A avatar';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
DO $$
DECLARE
  v_count int;
  v_id uuid;
  v_path text;
BEGIN
  SELECT count(*), (array_agg(id))[1], (array_agg(path))[1]
  INTO v_count, v_id, v_path
  FROM public.remove_avatar();
  IF v_count <> 1
     OR v_id <> current_setting('app.avatar_asset_id')::uuid
     OR v_path <> current_setting('app.avatar_path') THEN
    RAISE EXCEPTION 'TEST FAILED: owner remove_avatar path mismatch';
  END IF;

  SELECT count(*) INTO v_count FROM public.remove_avatar();
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: owner remove_avatar is not idempotent';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
