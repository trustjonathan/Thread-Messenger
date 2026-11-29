-- Migration: 20261130010000_storage_foundation.sql
-- Storage foundation for avatars, forum images, and chat media.
-- Written with the Thread contract-first / hardened SQL rules:
--   * Three PRIVATE buckets only; no public bucket is created.
--   * Client writes only through SECURITY DEFINER RPCs and scoped storage policies.
--   * Every RPC and helper pins search_path = public, private, pg_temp.
--   * REVOKE/GRANT are colocated with each object.
--   * Helpers live in the private schema.
--   * Cleanup logs counts only, never paths or filenames.
--
-- This migration is the backend counterpart of src/config/imageStorage.json.
-- tests/unit/image-storage-config.test.ts fails if those values drift.

-- ---------------------------------------------------------------------------
-- 1. Private configuration
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.image_storage_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);

ALTER TABLE private.image_storage_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.image_storage_config FROM PUBLIC, anon, authenticated;

INSERT INTO private.image_storage_config (key, value)
VALUES (
  'v1',
  '{
    "version": 1,
    "imagesEnabled": true,
    "budget": { "limitBytes": 1073741824, "refuseNewUploadsAboveRatio": 0.8 },
    "allowedMimeTypes": ["image/jpeg", "image/png", "image/webp"],
    "allowedBytes": { "avatar": 102400, "forumImage": 1048576, "chatMedia": 1048576 },
    "targetBytes": { "forumImage": 204800, "chatMedia": 204800 },
    "avatarTargetPx": 256,
    "signedUrlTtlSeconds": 600,
    "signedUrlRefreshMarginSeconds": 60,
    "rateLimits": {
      "avatar": { "max": 10, "windowSeconds": 3600 },
      "forumImage": { "max": 20, "windowSeconds": 3600 },
      "chatMedia": { "max": 50, "windowSeconds": 3600 },
      "report": { "max": 10, "windowSeconds": 3600 }
    },
    "chatRetention": {
      "openedDeleteAfterSeconds": 120,
      "unopenedDeleteAfterSeconds": 86400,
      "groupDeleteWhenAllOpened": true,
      "groupHardExpirySeconds": 86400
    },
    "orphanCleanupAfterHours": 24,
    "reportQuarantineDays": 30
  }'::jsonb
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

CREATE TABLE IF NOT EXISTS private.image_cleanup_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ran_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  deleted_count integer NOT NULL CHECK (deleted_count >= 0)
);

ALTER TABLE private.image_cleanup_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.image_cleanup_log FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Private buckets
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', false, 102400, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('forum-images', 'forum-images', false, 1048576, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 1048576, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 3. Public image metadata tables (RPC access only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.image_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL CHECK (bucket IN ('avatars', 'forum-images', 'chat-media')),
  kind text NOT NULL CHECK (kind IN ('avatar', 'forum_image', 'chat_media')),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  scope_id uuid,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1048576),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'quarantined', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  deleted_at timestamptz,
  storage_deleted_at timestamptz,
  CHECK ((kind = 'avatar' AND scope_id IS NULL) OR (kind IN ('forum_image', 'chat_media') AND scope_id IS NOT NULL)),
  CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.chat_media_opens (
  asset_id uuid NOT NULL REFERENCES public.image_assets(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  opened_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (asset_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.image_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.image_assets(id) ON DELETE RESTRICT,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  snapshot_path text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  CHECK (
    (status = 'open' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR (status IN ('actioned', 'dismissed', 'expired'))
  )
);

CREATE INDEX IF NOT EXISTS image_assets_owner_idx ON public.image_assets (owner_id, status);
CREATE INDEX IF NOT EXISTS image_assets_scope_idx ON public.image_assets (kind, scope_id, status);
CREATE INDEX IF NOT EXISTS image_assets_cleanup_idx
  ON public.image_assets (status, created_at, opened_at)
  WHERE status <> 'deleted';
CREATE INDEX IF NOT EXISTS image_reports_expiry_idx
  ON public.image_reports (expires_at)
  WHERE snapshot_path IS NOT NULL;

REVOKE ALL ON TABLE public.image_assets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.chat_media_opens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.image_reports FROM PUBLIC, anon, authenticated;

-- The service role inspects and marks cleanup targets directly from
-- image-guard. Grant only the privileges needed by that server-side flow.
GRANT SELECT, UPDATE ON TABLE public.image_assets TO service_role;
GRANT SELECT ON TABLE public.image_reports TO service_role;

ALTER TABLE public.image_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_media_opens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.image_reports ENABLE ROW LEVEL SECURITY;

-- No SELECT policies are intentional: all reads go through signed URLs issued
-- only after authorize_image_read() checks membership, visibility, and blocks.

-- ---------------------------------------------------------------------------
-- 4. Private helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.image_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT value FROM private.image_storage_config WHERE key = 'v1';
$$;

REVOKE ALL ON FUNCTION private.image_config() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.images_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT COALESCE((private.image_config() ->> 'imagesEnabled')::boolean, false);
$$;

REVOKE ALL ON FUNCTION private.images_enabled() FROM PUBLIC, anon, authenticated;

-- Supabase exposes object sizes in storage.objects.metadata->>'size'. Noncurrent
-- object versions, when versioning is enabled, are included because they are
-- also rows in storage.objects and also count toward the Storage quota.
CREATE OR REPLACE FUNCTION private.storage_total_bytes()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT COALESCE(sum(COALESCE(nullif(metadata ->> 'size', '')::bigint, 0)), 0)::bigint
  FROM storage.objects;
$$;

REVOKE ALL ON FUNCTION private.storage_total_bytes() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.image_upload_refusal_bytes()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT floor(
    (private.image_config() -> 'budget' ->> 'limitBytes')::numeric
    * (private.image_config() -> 'budget' ->> 'refuseNewUploadsAboveRatio')::numeric
  )::bigint;
$$;

REVOKE ALL ON FUNCTION private.image_upload_refusal_bytes() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.can_store_more_bytes(p_extra_bytes bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT private.images_enabled()
    AND private.storage_total_bytes() + GREATEST(p_extra_bytes, 0) <= private.image_upload_refusal_bytes();
$$;

REVOKE ALL ON FUNCTION private.can_store_more_bytes(bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.image_kind_for_bucket(p_bucket text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_bucket
    WHEN 'avatars' THEN 'avatar'
    WHEN 'forum-images' THEN 'forum_image'
    WHEN 'chat-media' THEN 'chat_media'
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.image_kind_for_bucket(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.image_max_bytes(p_kind text)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT (private.image_config() -> 'allowedBytes' ->> p_kind)::bigint;
$$;

REVOKE ALL ON FUNCTION private.image_max_bytes(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.image_extension_for_mime(p_mime_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_mime_type
    WHEN 'image/jpeg' THEN 'jpg'
    WHEN 'image/png' THEN 'png'
    WHEN 'image/webp' THEN 'webp'
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.image_extension_for_mime(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.image_mime_allowed(p_mime_type text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT p_mime_type = ANY (
    ARRAY(SELECT jsonb_array_elements_text(private.image_config() -> 'allowedMimeTypes'))
  );
$$;

REVOKE ALL ON FUNCTION private.image_mime_allowed(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.can_view_avatar(p_owner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT p_owner_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      p_owner_id = auth.uid()
      OR (
        NOT private.is_blocked_between(auth.uid(), p_owner_id)
        AND EXISTS (
          SELECT 1
          FROM public.conversation_members cm1
          JOIN public.conversation_members cm2
            ON cm2.conversation_id = cm1.conversation_id
           AND cm2.user_id = auth.uid()
           AND cm2.removed_at IS NULL
          WHERE cm1.user_id = p_owner_id
            AND cm1.removed_at IS NULL
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION private.can_view_avatar(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.can_view_image_asset(p_asset_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_asset public.image_assets;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  IF private.is_platform_admin() THEN
    RETURN true;
  END IF;

  SELECT * INTO v_asset FROM public.image_assets WHERE id = p_asset_id;
  IF NOT FOUND OR v_asset.status <> 'ready' THEN
    RETURN false;
  END IF;

  IF v_asset.kind = 'avatar' THEN
    RETURN private.can_view_avatar(v_asset.owner_id);
  END IF;

  IF private.is_hidden_forum_author(v_asset.owner_id) THEN
    RETURN false;
  END IF;

  IF v_asset.kind = 'forum_image' THEN
    RETURN private.is_forum_member(v_asset.scope_id);
  END IF;

  IF v_asset.kind = 'chat_media' THEN
    IF NOT private.is_active_conversation_member(v_asset.scope_id) THEN
      RETURN false;
    END IF;
    -- A block hides media only between the two people involved. In groups, a
    -- block with a bystander must not hide a different member's photo.
    IF private.is_blocked_between(auth.uid(), v_asset.owner_id) THEN
      RETURN false;
    END IF;
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.can_view_image_asset(uuid) FROM PUBLIC, anon, authenticated;

-- Called from the storage.objects INSERT policy. The matching pending asset row
-- means an upload cannot start without first going through prepare_image_upload.
CREATE OR REPLACE FUNCTION private.allow_image_object_insert(
  p_bucket text,
  p_path text,
  p_metadata jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_owner uuid;
  v_kind text;
  v_size bigint;
  v_pending_size bigint;
  v_mime text;
  v_auth uuid;
BEGIN
  v_auth := auth.uid();
  IF v_auth IS NULL OR p_bucket IS NULL OR p_path IS NULL THEN
    RETURN false;
  END IF;

  v_kind := private.image_kind_for_bucket(p_bucket);
  IF v_kind IS NULL OR NOT private.images_enabled() THEN
    RETURN false;
  END IF;

  IF p_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$' THEN
    RETURN false;
  END IF;

  v_owner := split_part(p_path, '/', 1)::uuid;
  IF v_owner <> v_auth THEN
    RETURN false;
  END IF;

  -- Supabase can evaluate this policy before metadata->>'size' is populated.
  -- Validate the fields that are present, and fall back to the pending asset's
  -- declared size. finalize_image_upload() re-checks the persisted Storage
  -- metadata before an asset becomes ready.
  IF p_metadata IS NOT NULL AND p_metadata <> '{}'::jsonb THEN
    v_mime := p_metadata ->> 'mimetype';
    IF v_mime IS NOT NULL AND NOT private.image_mime_allowed(v_mime) THEN
      RETURN false;
    END IF;
    IF p_metadata ? 'size' THEN
      v_size := nullif(p_metadata ->> 'size', '')::bigint;
      IF v_size IS NULL OR v_size <= 0 OR v_size > private.image_max_bytes(v_kind) THEN
        RETURN false;
      END IF;
    END IF;
  END IF;

  SELECT a.size_bytes INTO v_pending_size
  FROM public.image_assets a
  WHERE a.bucket = p_bucket
    AND a.storage_path = p_path
    AND a.owner_id = v_auth
    AND a.status = 'pending'
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  RETURN private.can_store_more_bytes(COALESCE(v_size, v_pending_size));
END;
$$;

REVOKE ALL ON FUNCTION private.allow_image_object_insert(text, text, jsonb) FROM PUBLIC, anon;
-- The storage.objects INSERT policy evaluates this SECURITY DEFINER helper as
-- the uploading user, so the authenticated role needs EXECUTE. The private
-- schema is not exposed through PostgREST, so this is not a callable RPC.
GRANT EXECUTE ON FUNCTION private.allow_image_object_insert(text, text, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Storage RLS policies: scoped inserts only, no client reads/updates/deletes.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS image_objects_insert_own_path ON storage.objects;
CREATE POLICY image_objects_insert_own_path ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (private.allow_image_object_insert(bucket_id, name, metadata));

-- No SELECT policy for anon or authenticated: createSignedUrls is performed by
-- the service-role image-guard Edge Function after authorize_image_read().
-- Listing is therefore denied by default for client roles.

-- ---------------------------------------------------------------------------
-- 6. Client RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_image_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT private.image_config();
$$;

REVOKE ALL ON FUNCTION public.get_image_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_image_config() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prepare_image_upload(
  p_bucket text,
  p_mime_type text,
  p_size_bytes bigint,
  p_scope_id uuid DEFAULT NULL
)
RETURNS TABLE (asset_id uuid, bucket text, path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_asset_id uuid;
  v_kind text;
  v_extension text;
  v_rate jsonb;
  v_member uuid;
  v_has_block boolean;
BEGIN
  IF v_auth IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF NOT private.images_enabled() THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  v_kind := private.image_kind_for_bucket(p_bucket);
  v_extension := private.image_extension_for_mime(p_mime_type);
  IF v_kind IS NULL OR v_extension IS NULL OR NOT private.image_mime_allowed(p_mime_type) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > private.image_max_bytes(v_kind) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF NOT private.can_store_more_bytes(p_size_bytes) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  IF v_kind = 'avatar' AND p_scope_id IS NOT NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF v_kind = 'forum_image' AND NOT private.is_forum_member(p_scope_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;
  IF v_kind = 'chat_media' THEN
    IF NOT private.is_active_conversation_member(p_scope_id) THEN
      RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
    END IF;
    SELECT bool_or(private.is_blocked_between(v_auth, cm.user_id))
      INTO v_has_block
    FROM public.conversation_members cm
    WHERE cm.conversation_id = p_scope_id
      AND cm.removed_at IS NULL
      AND cm.user_id <> v_auth;
    IF COALESCE(v_has_block, false) THEN
      RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_rate := private.image_config() -> 'rateLimits' -> v_kind;
  IF NOT private.check_rate_limit(
    'image_upload:' || v_kind || ':' || v_auth::text,
    (v_rate ->> 'max')::int,
    (v_rate ->> 'windowSeconds')::int * interval '1 second'
  ) THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  v_asset_id := gen_random_uuid();
  INSERT INTO public.image_assets (
    id, bucket, kind, owner_id, scope_id, storage_path, mime_type, size_bytes, status
  )
  VALUES (
    v_asset_id,
    p_bucket,
    v_kind,
    v_auth,
    p_scope_id,
    v_auth::text || '/' || v_asset_id::text || '.' || v_extension,
    p_mime_type,
    p_size_bytes,
    'pending'
  );

  RETURN QUERY
    SELECT a.id, a.bucket, a.storage_path FROM public.image_assets a WHERE a.id = v_asset_id;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_image_upload(text, text, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_image_upload(text, text, bigint, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_image_upload(p_asset_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_asset public.image_assets;
  v_object_size bigint;
  v_object_mime text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_asset FROM public.image_assets WHERE id = p_asset_id;
  IF NOT FOUND OR v_asset.owner_id <> auth.uid() OR v_asset.status <> 'pending' THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    COALESCE(nullif(o.metadata ->> 'size', '')::bigint, 0),
    o.metadata ->> 'mimetype'
  INTO v_object_size, v_object_mime
  FROM storage.objects o
  WHERE o.bucket_id = v_asset.bucket
    AND o.name = v_asset.storage_path;

  IF NOT FOUND OR v_object_size <> v_asset.size_bytes OR v_object_mime <> v_asset.mime_type THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.image_assets SET status = 'ready' WHERE id = p_asset_id;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_image_upload(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_image_upload(uuid) TO authenticated;

-- Marks the caller's previous avatar as deleted and returns the old physical
-- paths. The service-role image-guard function removes those objects and then
-- calls confirm_image_cleanup(); a replacement therefore cannot orphan a file.
CREATE OR REPLACE FUNCTION public.replace_avatar(p_asset_id uuid)
RETURNS TABLE (id uuid, bucket text, path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_asset public.image_assets;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_asset FROM public.image_assets WHERE public.image_assets.id = p_asset_id;
  IF NOT FOUND
     OR v_asset.owner_id <> auth.uid()
     OR v_asset.kind <> 'avatar'
     OR v_asset.status <> 'ready' THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
    SELECT a.id, a.bucket, a.storage_path
    FROM public.image_assets a
    WHERE a.owner_id = auth.uid()
      AND a.kind = 'avatar'
      AND a.status = 'ready'
      AND a.id <> p_asset_id;

  UPDATE public.image_assets AS a
  SET status = 'deleted', deleted_at = now(), storage_deleted_at = NULL
  WHERE a.owner_id = auth.uid()
    AND a.kind = 'avatar'
    AND a.status = 'ready'
    AND a.id <> p_asset_id;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_avatar(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_avatar(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorize_image_read(p_asset_ids uuid[])
RETURNS TABLE (id uuid, bucket text, path text, expires_in integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_requested uuid;
  v_asset public.image_assets;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;
  IF coalesce(array_length(p_asset_ids, 1), 0) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  FOR v_requested IN SELECT DISTINCT unnest(p_asset_ids)
  LOOP
    SELECT * INTO v_asset FROM public.image_assets WHERE image_assets.id = v_requested;
    IF FOUND AND private.can_view_image_asset(v_requested) THEN
      id := v_asset.id;
      bucket := v_asset.bucket;
      path := v_asset.storage_path;
      expires_in := (private.image_config() ->> 'signedUrlTtlSeconds')::integer;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_image_read(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_image_read(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_image_opened(p_asset_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_asset public.image_assets;
  v_is_group boolean;
  v_member_count int;
  v_open_count int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_asset FROM public.image_assets WHERE id = p_asset_id;
  IF NOT FOUND OR v_asset.kind <> 'chat_media' OR v_asset.status <> 'ready' THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;
  IF NOT private.can_view_image_asset(p_asset_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.chat_media_opens (asset_id, user_id)
  VALUES (p_asset_id, auth.uid())
  ON CONFLICT (asset_id, user_id) DO NOTHING;

  UPDATE public.image_assets
  SET opened_at = COALESCE(opened_at, now())
  WHERE id = p_asset_id;

  SELECT c.kind = 'group' INTO v_is_group
  FROM public.conversations c WHERE c.id = v_asset.scope_id;

  IF NOT COALESCE(v_is_group, false) THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO v_member_count
  FROM public.conversation_members
  WHERE conversation_id = v_asset.scope_id AND removed_at IS NULL;

  SELECT count(*) INTO v_open_count
  FROM public.chat_media_opens o
  JOIN public.conversation_members cm
    ON cm.user_id = o.user_id
   AND cm.conversation_id = v_asset.scope_id
   AND cm.removed_at IS NULL
  WHERE o.asset_id = p_asset_id;

  IF v_member_count > 0 AND v_open_count >= v_member_count THEN
    UPDATE public.image_assets SET deleted_at = now(), status = 'deleted' WHERE id = p_asset_id;
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_image_opened(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_image_opened(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_image(p_asset_id uuid, p_reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_report_id uuid;
  v_rate jsonb := private.image_config() -> 'rateLimits' -> 'report';
BEGIN
  IF v_auth IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;
  IF NOT private.can_view_image_asset(p_asset_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF NOT private.check_rate_limit(
    'image_report:' || v_auth::text,
    (v_rate ->> 'max')::int,
    (v_rate ->> 'windowSeconds')::int * interval '1 second'
  ) THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  v_report_id := gen_random_uuid();
  INSERT INTO public.image_reports (id, asset_id, reporter_id, reason, expires_at)
  VALUES (
    v_report_id,
    p_asset_id,
    v_auth,
    btrim(p_reason),
    now() + (private.image_config() ->> 'reportQuarantineDays')::int * interval '1 day'
  );
  RETURN v_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.report_image(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_image(uuid, text) TO authenticated;

-- Service-role hook used by image-guard to copy a reported image into the
-- admin-only quarantine prefix before the snapshot is attached to the report.
CREATE OR REPLACE FUNCTION public.authorize_report_snapshot(p_report_id uuid)
RETURNS TABLE (report_id uuid, asset_id uuid, bucket text, path text, extension text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT r.id, r.asset_id, a.bucket, a.storage_path, private.image_extension_for_mime(a.mime_type)
  FROM public.image_reports r
  JOIN public.image_assets a ON a.id = r.asset_id
  WHERE r.id = p_report_id
    AND r.snapshot_path IS NULL
    AND now() < r.expires_at;
$$;

REVOKE ALL ON FUNCTION public.authorize_report_snapshot(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_report_snapshot(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Admin budget RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS TABLE (
  total_bytes bigint,
  by_bucket jsonb,
  limit_bytes bigint,
  refusal_bytes bigint,
  images_enabled boolean,
  can_accept_upload boolean,
  metadata_source text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_by_bucket jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;
  IF NOT private.is_platform_admin() THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_object_agg(bucket_id, bucket_bytes), '{}'::jsonb)
  INTO v_by_bucket
  FROM (
    SELECT b.bucket_id, COALESCE(sum(COALESCE(nullif(o.metadata ->> 'size', '')::bigint, 0)), 0)::bigint AS bucket_bytes
    FROM (VALUES ('avatars'), ('forum-images'), ('chat-media')) AS b(bucket_id)
    LEFT JOIN storage.objects o ON o.bucket_id = b.bucket_id
    GROUP BY b.bucket_id
  ) AS sizes;

  total_bytes := private.storage_total_bytes();
  by_bucket := v_by_bucket;
  limit_bytes := (private.image_config() -> 'budget' ->> 'limitBytes')::bigint;
  refusal_bytes := private.image_upload_refusal_bytes();
  images_enabled := private.images_enabled();
  can_accept_upload := private.images_enabled()
    AND private.storage_total_bytes() < private.image_upload_refusal_bytes();
  metadata_source := 'storage.objects.metadata->>''size''';
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.get_storage_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Service-role cleanup and quarantine hooks
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_image_cleanup_targets()
RETURNS TABLE (bucket text, path text, asset_id uuid, report_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_orphan interval := (private.image_config() ->> 'orphanCleanupAfterHours')::int * interval '1 hour';
  v_opened interval := (private.image_config() -> 'chatRetention' ->> 'openedDeleteAfterSeconds')::int * interval '1 second';
  v_unopened interval := (private.image_config() -> 'chatRetention' ->> 'unopenedDeleteAfterSeconds')::int * interval '1 second';
  v_asset public.image_assets;
BEGIN
  -- This function is executable only by service_role; client roles have no grant.
  FOR v_asset IN
    SELECT a.*
    FROM public.image_assets a
    WHERE a.storage_deleted_at IS NULL
      AND (
        (a.status = 'pending' AND now() - a.created_at > v_orphan)
        OR (a.status = 'deleted')
        OR (a.kind = 'chat_media' AND a.status = 'ready' AND a.opened_at IS NOT NULL AND now() - a.opened_at > v_opened)
        OR (a.kind = 'chat_media' AND a.status = 'ready' AND a.opened_at IS NULL AND now() - a.created_at > v_unopened)
      )
  LOOP
    bucket := v_asset.bucket;
    path := v_asset.storage_path;
    asset_id := v_asset.id;
    report_id := NULL;
    RETURN NEXT;
  END LOOP;

  RETURN QUERY
    SELECT CASE WHEN r.asset_id IS NOT NULL THEN
        (SELECT a.bucket FROM public.image_assets a WHERE a.id = r.asset_id)
      END,
      r.snapshot_path,
      NULL::uuid,
      r.id
    FROM public.image_reports r
    WHERE r.snapshot_path IS NOT NULL
      AND now() > r.expires_at;
END;
$$;

REVOKE ALL ON FUNCTION public.get_image_cleanup_targets() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_image_cleanup_targets() TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_image_cleanup(
  p_asset_ids uuid[],
  p_report_ids uuid[]
)
RETURNS TABLE (kind text, deleted_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_assets int := 0;
  v_reports int := 0;
BEGIN
  -- This function is executable only by service_role; client roles have no grant.
  UPDATE public.image_assets
  SET status = 'deleted', deleted_at = COALESCE(deleted_at, now()), storage_deleted_at = now()
  WHERE id = ANY(p_asset_ids)
    AND storage_deleted_at IS NULL;
  GET DIAGNOSTICS v_assets = ROW_COUNT;

  UPDATE public.image_reports
  SET status = 'expired', snapshot_path = NULL
  WHERE id = ANY(p_report_ids)
    AND snapshot_path IS NOT NULL;
  GET DIAGNOSTICS v_reports = ROW_COUNT;

  IF v_assets > 0 THEN
    INSERT INTO private.image_cleanup_log (kind, deleted_count) VALUES ('image_asset', v_assets);
  END IF;
  IF v_reports > 0 THEN
    INSERT INTO private.image_cleanup_log (kind, deleted_count) VALUES ('report_snapshot', v_reports);
  END IF;

  RETURN QUERY SELECT 'image_asset'::text, v_assets WHERE v_assets > 0;
  RETURN QUERY SELECT 'report_snapshot'::text, v_reports WHERE v_reports > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_image_cleanup(uuid[], uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_image_cleanup(uuid[], uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION private.attach_image_report_snapshot(p_report_id uuid, p_snapshot_path text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_snapshot_path IS NULL OR p_snapshot_path !~ '^quarantine/[0-9a-f-]+/[0-9a-f-]+\.(jpg|png|webp)$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.image_reports
  SET snapshot_path = p_snapshot_path
  WHERE id = p_report_id
    AND snapshot_path IS NULL
    AND now() < expires_at;
END;
$$;

REVOKE ALL ON FUNCTION private.attach_image_report_snapshot(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.attach_image_report_snapshot(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.attach_image_report_snapshot(
  p_report_id uuid,
  p_snapshot_path text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT private.attach_image_report_snapshot(p_report_id, p_snapshot_path);
$$;

REVOKE ALL ON FUNCTION public.attach_image_report_snapshot(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_image_report_snapshot(uuid, text) TO service_role;

-- No image table is published to Realtime.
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
    RAISE EXCEPTION 'Storage foundation tables must not be published to Realtime';
  END IF;
END $$;
