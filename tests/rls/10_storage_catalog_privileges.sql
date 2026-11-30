-- Test 10: Storage Catalog Privilege Audit
-- Verifies private buckets, exact table/function grants, SECURITY DEFINER
-- search_path pinning, scoped storage.objects policies, and no Realtime.

BEGIN;

-- 1. Exactly three private buckets with the agreed caps.
DO $$
DECLARE
  v_bucket text;
  v_public boolean;
  v_limit bigint;
BEGIN
  FOREACH v_bucket IN ARRAY ARRAY['avatars', 'forum-images', 'chat-media']
  LOOP
    SELECT public, file_size_limit INTO v_public, v_limit
    FROM storage.buckets WHERE id = v_bucket;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'TEST FAILED: private bucket % is missing', v_bucket;
    END IF;
    IF v_public THEN
      RAISE EXCEPTION 'TEST FAILED: bucket % is public', v_bucket;
    END IF;
  END LOOP;

  SELECT file_size_limit INTO v_limit FROM storage.buckets WHERE id = 'avatars';
  IF v_limit <> 102400 THEN
    RAISE EXCEPTION 'TEST FAILED: avatar bucket limit is %', v_limit;
  END IF;

  SELECT file_size_limit INTO v_limit FROM storage.buckets WHERE id = 'forum-images';
  IF v_limit <> 1048576 THEN
    RAISE EXCEPTION 'TEST FAILED: forum image bucket limit is %', v_limit;
  END IF;

  SELECT file_size_limit INTO v_limit FROM storage.buckets WHERE id = 'chat-media';
  IF v_limit <> 1048576 THEN
    RAISE EXCEPTION 'TEST FAILED: chat media bucket limit is %', v_limit;
  END IF;

  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id NOT IN ('avatars', 'forum-images', 'chat-media')) THEN
    RAISE EXCEPTION 'TEST FAILED: unexpected extra storage bucket exists';
  END IF;
END $$;

-- 2. Image metadata tables have no direct client privileges.
DO $$
DECLARE
  v_table text;
  v_priv text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['image_assets', 'chat_media_opens', 'image_reports']
  LOOP
    FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
    LOOP
      IF has_table_privilege('anon', 'public.' || v_table, v_priv) THEN
        RAISE EXCEPTION 'TEST FAILED: anon has % on public.%', v_priv, v_table;
      END IF;
      IF has_table_privilege('authenticated', 'public.' || v_table, v_priv) THEN
        RAISE EXCEPTION 'TEST FAILED: authenticated has % on public.%', v_priv, v_table;
      END IF;
    END LOOP;
  END LOOP;

  IF has_table_privilege('authenticated', 'private.image_storage_config', 'SELECT') THEN
    RAISE EXCEPTION 'TEST FAILED: authenticated can read private.image_storage_config';
  END IF;
  IF has_table_privilege('authenticated', 'private.image_cleanup_log', 'SELECT') THEN
    RAISE EXCEPTION 'TEST FAILED: authenticated can read private.image_cleanup_log';
  END IF;
END $$;

-- 3. Public RPCs: exact anon/auth EXECUTE expectations and SECURITY DEFINER.
DO $$
DECLARE
  v_name text;
  v_nargs int;
  v_anon_expected boolean;
  v_auth_expected boolean;
  v_oid oid;
  v_prosecdef boolean;
  v_proconfig text[];
BEGIN
  FOR v_name, v_nargs, v_anon_expected, v_auth_expected IN
    SELECT * FROM (VALUES
      ('get_image_config'::text, 0::int, false, true),
      ('prepare_image_upload'::text, 4::int, false, true),
      ('finalize_image_upload'::text, 1::int, false, true),
      ('replace_avatar'::text, 1::int, false, true),
      ('set_avatar_seed'::text, 1::int, false, true),
      ('authorize_image_read'::text, 1::int, false, true),
      ('mark_image_opened'::text, 1::int, false, true),
      ('report_image'::text, 2::int, false, true),
      ('get_storage_usage'::text, 0::int, false, true),
      ('get_image_cleanup_targets'::text, 0::int, false, false),
      ('authorize_report_snapshot'::text, 1::int, false, false),
      ('attach_image_report_snapshot'::text, 2::int, false, false),
      ('confirm_image_cleanup'::text, 2::int, false, false)
    ) AS expected(name, nargs, anon_expected, auth_expected)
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
    IF has_function_privilege('authenticated', v_oid, 'EXECUTE') IS DISTINCT FROM v_auth_expected THEN
      RAISE EXCEPTION 'TEST FAILED: unexpected authenticated EXECUTE on public.%', v_name;
    END IF;
  END LOOP;
END $$;

-- 4. Private helpers are never executable by anon. The one helper invoked by
-- the storage.objects INSERT policy is executable by authenticated, but the
-- private schema is not exposed through PostgREST.
DO $$
DECLARE
  v_name text;
  v_nargs int;
  v_oid oid;
BEGIN
  FOR v_name, v_nargs IN
    SELECT * FROM (VALUES
      ('image_config'::text, 0::int),
      ('images_enabled'::text, 0::int),
      ('storage_total_bytes'::text, 0::int),
      ('image_upload_refusal_bytes'::text, 0::int),
      ('can_store_more_bytes'::text, 1::int),
      ('image_kind_for_bucket'::text, 1::int),
      ('image_max_bytes'::text, 1::int),
      ('image_extension_for_mime'::text, 1::int),
      ('image_mime_allowed'::text, 1::int),
      ('can_view_avatar'::text, 1::int),
      ('can_view_image_asset'::text, 1::int),
      ('attach_image_report_snapshot'::text, 2::int)
    ) AS expected(name, nargs)
  LOOP
    SELECT p.oid INTO v_oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname = v_name AND p.pronargs = v_nargs;

    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'TEST FAILED: private.% with % args not found', v_name, v_nargs;
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'TEST FAILED: anon can EXECUTE private.%', v_name;
    END IF;
    IF has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'TEST FAILED: authenticated can EXECUTE private.%', v_name;
    END IF;
  END LOOP;
END $$;

-- The scoped INSERT policy needs EXECUTE on its SECURITY DEFINER helper, but
-- anon must still be denied and the helper is not a public RPC.
DO $$
DECLARE
  v_oid oid;
BEGIN
  SELECT p.oid INTO v_oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'private'
    AND p.proname = 'allow_image_object_insert'
    AND p.pronargs = 3;

  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'TEST FAILED: private.allow_image_object_insert not found';
  END IF;
  IF has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST FAILED: anon can EXECUTE private.allow_image_object_insert';
  END IF;
  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST FAILED: INSERT policy helper is not executable by authenticated';
  END IF;
END $$;

-- 5. Only the scoped INSERT policy exists on storage.objects for images.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname = 'image_objects_insert_own_path'
    AND cmd = 'INSERT'
    AND 'authenticated' = ANY(roles);

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: expected one scoped image INSERT policy, found %', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname LIKE 'image_%'
    AND cmd <> 'INSERT';

  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST FAILED: % non-INSERT image storage policies exist', v_count;
  END IF;
END $$;

-- 6. No image table is published to Realtime.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime'
    AND schemaname = 'public'
    AND tablename IN ('image_assets', 'chat_media_opens', 'image_reports');

  IF v_count > 0 THEN
    RAISE EXCEPTION 'TEST FAILED: % image table(s) are in supabase_realtime', v_count;
  END IF;
END $$;

ROLLBACK;
