-- Test 09: Forums Catalog Privilege Audit
-- Verifies exact table grants, function grants, search_path pinning, and the
-- absence of forum tables from supabase_realtime.

BEGIN;

-- 1. Table grants: SELECT only for authenticated, nothing for anon.
DO $$
DECLARE
  v_table text;
  v_priv text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['forums', 'forum_members', 'forum_posts', 'forum_comments', 'forum_reports']
  LOOP
    IF NOT has_table_privilege('authenticated', 'public.' || v_table, 'SELECT') THEN
      RAISE EXCEPTION 'TEST FAILED: authenticated cannot SELECT public.%', v_table;
    END IF;

    IF has_table_privilege('anon', 'public.' || v_table, 'SELECT') THEN
      RAISE EXCEPTION 'TEST FAILED: anon can SELECT public.%', v_table;
    END IF;

    FOREACH v_priv IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
    LOOP
      IF has_table_privilege('authenticated', 'public.' || v_table, v_priv) THEN
        RAISE EXCEPTION 'TEST FAILED: authenticated has % on public.%', v_priv, v_table;
      END IF;
      IF has_table_privilege('anon', 'public.' || v_table, v_priv) THEN
        RAISE EXCEPTION 'TEST FAILED: anon has % on public.%', v_priv, v_table;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- 2. Private tables have no client privileges.
DO $$
BEGIN
  IF has_table_privilege('authenticated', 'private.platform_admins', 'SELECT') THEN
    RAISE EXCEPTION 'TEST FAILED: authenticated can SELECT private.platform_admins';
  END IF;
  IF has_table_privilege('anon', 'private.platform_admins', 'SELECT') THEN
    RAISE EXCEPTION 'TEST FAILED: anon can SELECT private.platform_admins';
  END IF;
END $$;

-- 3. Public forum functions: exact anon/auth EXECUTE expectations.
DO $$
DECLARE
  v_name text;
  v_nargs int;
  v_anon_expected boolean;
  v_oid oid;
  v_prosecdef boolean;
  v_proconfig text[];
BEGIN
  FOR v_name, v_nargs, v_anon_expected IN
    SELECT * FROM (VALUES
      ('get_forum_preview'::text, 1::int, true),
      ('list_forums'::text, 3::int, false),
      ('get_forum'::text, 1::int, false),
      ('create_forum'::text, 3::int, false),
      ('archive_forum'::text, 1::int, false),
      ('promote_forum_moderator'::text, 2::int, false),
      ('join_forum'::text, 1::int, false),
      ('leave_forum'::text, 1::int, false),
      ('list_posts'::text, 4::int, false),
      ('get_post'::text, 1::int, false),
      ('create_post'::text, 3::int, false),
      ('list_comments'::text, 4::int, false),
      ('create_comment'::text, 2::int, false),
      ('delete_post'::text, 1::int, false),
      ('delete_comment'::text, 1::int, false),
      ('report_content'::text, 4::int, false),
      ('resolve_report'::text, 2::int, false),
      ('ban_forum_member'::text, 2::int, false),
      ('unban_forum_member'::text, 2::int, false),
      ('remove_avatar'::text, 0::int, false)
    ) AS expected(name, nargs, anon_expected)
  LOOP
    SELECT p.oid, p.prosecdef, p.proconfig
    INTO v_oid, v_prosecdef, v_proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = v_name AND p.pronargs = v_nargs;

    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'TEST FAILED: public.% with % args not found', v_name, v_nargs;
    END IF;
    IF NOT v_prosecdef THEN
      RAISE EXCEPTION 'TEST FAILED: public.% is not SECURITY DEFINER', v_name;
    END IF;
    IF v_proconfig IS NULL OR NOT ('search_path=public, private, pg_temp' = ANY(v_proconfig)) THEN
      RAISE EXCEPTION 'TEST FAILED: public.% does not pin search_path', v_name;
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE') IS DISTINCT FROM v_anon_expected THEN
      RAISE EXCEPTION 'TEST FAILED: unexpected anon EXECUTE on public.%', v_name;
    END IF;
    IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'TEST FAILED: authenticated cannot EXECUTE public.%', v_name;
    END IF;
  END LOOP;
END $$;

-- 4. Private helpers: only RLS helpers are executable by authenticated.
DO $$
DECLARE
  v_name text;
  v_nargs int;
  v_auth_expected boolean;
  v_oid oid;
  v_proconfig text[];
BEGIN
  FOR v_name, v_nargs, v_auth_expected IN
    SELECT * FROM (VALUES
      ('is_platform_admin'::text, 0::int, true),
      ('is_forum_member'::text, 1::int, true),
      ('is_forum_moderator'::text, 1::int, true),
      ('is_forum_owner'::text, 1::int, true),
      ('is_hidden_forum_author'::text, 1::int, false),
      ('can_view_avatar'::text, 1::int, false),
      ('can_view_image_asset'::text, 1::int, false),
      ('current_avatar_asset_id'::text, 1::int, true),
      ('check_rate_limit'::text, 3::int, false)
    ) AS expected(name, nargs, auth_expected)
  LOOP
    SELECT p.oid, p.proconfig
    INTO v_oid, v_proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname = v_name AND p.pronargs = v_nargs;

    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'TEST FAILED: private.% with % args not found', v_name, v_nargs;
    END IF;
    IF v_proconfig IS NULL OR NOT ('search_path=public, private, pg_temp' = ANY(v_proconfig)) THEN
      RAISE EXCEPTION 'TEST FAILED: private.% does not pin search_path', v_name;
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'TEST FAILED: anon can EXECUTE private.%', v_name;
    END IF;
    IF has_function_privilege('authenticated', v_oid, 'EXECUTE') IS DISTINCT FROM v_auth_expected THEN
      RAISE EXCEPTION 'TEST FAILED: unexpected authenticated EXECUTE on private.%', v_name;
    END IF;
  END LOOP;
END $$;

-- 5. Forum author RPCs expose stable asset IDs, never storage paths.
DO $$
DECLARE
  v_name text;
  v_signature text;
  v_expected text[];
  v_actual text[];
BEGIN
  FOR v_name, v_signature, v_expected IN
    SELECT * FROM (VALUES
      (
        'list_posts'::text,
        'public.list_posts(uuid, timestamptz, uuid, integer)'::text,
        ARRAY[
          'id', 'forum_id', 'author_id', 'title', 'body', 'created_at',
          'edited_at', 'deleted_at', 'comment_count', 'author_display_name',
          'author_username', 'author_avatar_seed', 'author_avatar_asset_id',
          'image_asset_id'
        ]::text[]
      ),
      (
        'get_post'::text,
        'public.get_post(uuid)'::text,
        ARRAY[
          'id', 'forum_id', 'author_id', 'title', 'body', 'created_at',
          'edited_at', 'deleted_at', 'comment_count', 'author_display_name',
          'author_username', 'author_avatar_seed', 'author_avatar_asset_id',
          'image_asset_id'
        ]::text[]
      ),
      (
        'create_post'::text,
        'public.create_post(uuid, text, text, uuid)'::text,
        ARRAY[
          'id', 'forum_id', 'author_id', 'title', 'body', 'created_at',
          'edited_at', 'deleted_at', 'comment_count', 'author_display_name',
          'author_username', 'author_avatar_seed', 'author_avatar_asset_id',
          'image_asset_id'
        ]::text[]
      ),
      (
        'list_comments'::text,
        'public.list_comments(uuid, timestamptz, uuid, integer)'::text,
        ARRAY[
          'id', 'post_id', 'author_id', 'body', 'created_at', 'deleted_at',
          'author_display_name', 'author_username', 'author_avatar_seed',
          'author_avatar_asset_id', 'image_asset_id'
        ]::text[]
      ),
      (
        'create_comment'::text,
        'public.create_comment(uuid, text, uuid)'::text,
        ARRAY[
          'id', 'post_id', 'author_id', 'body', 'created_at', 'deleted_at',
          'author_display_name', 'author_username', 'author_avatar_seed',
          'author_avatar_asset_id', 'image_asset_id'
        ]::text[]
      )
    ) AS expected(name, signature, columns)
  LOOP
    SELECT array_agg(a.attname::text ORDER BY a.attnum)
    INTO v_actual
    FROM pg_proc p
    JOIN pg_attribute a ON a.attrelid = p.typrelid
    WHERE p.oid = to_regprocedure(v_signature)
      AND a.attnum > 0
      AND NOT a.attisdropped;

    IF v_actual IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'TEST FAILED: public.% returns %, expected %', v_name, v_actual, v_expected;
    END IF;
  END LOOP;
END $$;

-- 6. Person-returning avatar RPCs keep nullable asset IDs adjacent to seeds.
DO $$
DECLARE
  v_name text;
  v_signature text;
  v_expected text[];
  v_actual text[];
BEGIN
  FOR v_name, v_signature, v_expected IN
    SELECT * FROM (VALUES
      (
        'list_conversations'::text,
        'public.list_conversations()'::text,
        ARRAY[
          'conversation_id', 'created_at', 'kind', 'title', 'description',
          'created_by', 'other_user_id', 'other_username', 'other_display_name',
          'other_avatar_seed', 'other_avatar_asset_id', 'member_count',
          'last_message_id', 'last_message_body', 'last_message_sender_id',
          'last_message_created_at', 'unread_count', 'other_last_read_at',
          'other_last_delivered_at'
        ]::text[]
      ),
      (
        'list_group_members'::text,
        'public.list_group_members(uuid)'::text,
        ARRAY[
          'user_id', 'username', 'display_name', 'avatar_seed',
          'avatar_asset_id', 'role', 'joined_at', 'last_read_at'
        ]::text[]
      ),
      (
        'search_user_by_username'::text,
        'public.search_user_by_username(text)'::text,
        ARRAY['id', 'username', 'display_name', 'avatar_seed', 'avatar_asset_id']::text[]
      ),
      (
        'search_users_by_prefix'::text,
        'public.search_users_by_prefix(text)'::text,
        ARRAY['id', 'username', 'display_name', 'avatar_seed', 'avatar_asset_id']::text[]
      ),
      (
        'resolve_invite'::text,
        'public.resolve_invite(text)'::text,
        ARRAY['username', 'display_name', 'avatar_seed', 'avatar_asset_id']::text[]
      ),
      (
        'remove_avatar'::text,
        'public.remove_avatar()'::text,
        ARRAY['id', 'bucket', 'path']::text[]
      )
    ) AS expected(name, signature, columns)
  LOOP
    SELECT array_agg(a.attname::text ORDER BY a.attnum)
    INTO v_actual
    FROM pg_proc p
    JOIN pg_attribute a ON a.attrelid = p.typrelid
    WHERE p.oid = to_regprocedure(v_signature)
      AND a.attnum > 0
      AND NOT a.attisdropped;

    IF v_actual IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'TEST FAILED: public.% returns %, expected %', v_name, v_actual, v_expected;
    END IF;
  END LOOP;
END $$;

-- 7. No forum table is published to Realtime.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime'
    AND schemaname = 'public'
    AND tablename LIKE 'forum%';

  IF v_count > 0 THEN
    RAISE EXCEPTION 'TEST FAILED: % forum table(s) are in supabase_realtime', v_count;
  END IF;
END $$;

ROLLBACK;
