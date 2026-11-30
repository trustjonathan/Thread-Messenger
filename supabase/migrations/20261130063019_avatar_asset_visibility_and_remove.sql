-- Avatar asset IDs and reads follow one visibility rule: owner, unblocked
-- active conversation peers, or unblocked active members of the same forum.

CREATE OR REPLACE FUNCTION private.can_view_avatar(p_owner_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF v_auth IS NULL OR p_owner_id IS NULL THEN
    RETURN false;
  END IF;

  IF v_auth = p_owner_id THEN
    RETURN true;
  END IF;

  IF private.is_hidden_forum_author(p_owner_id)
     OR private.is_blocked_between(v_auth, p_owner_id) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.conversation_members cm1
    JOIN public.conversation_members cm2
      ON cm2.conversation_id = cm1.conversation_id
     AND cm2.user_id = v_auth
     AND cm2.removed_at IS NULL
    WHERE cm1.user_id = p_owner_id
      AND cm1.removed_at IS NULL
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.forum_members fm1
    JOIN public.forum_members fm2
      ON fm2.forum_id = fm1.forum_id
     AND fm2.user_id = v_auth
     AND fm2.left_at IS NULL
     AND fm2.banned_at IS NULL
    JOIN public.forums f
      ON f.id = fm1.forum_id
     AND f.archived_at IS NULL
    WHERE fm1.user_id = p_owner_id
      AND fm1.left_at IS NULL
      AND fm1.banned_at IS NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION private.can_view_avatar(uuid) FROM PUBLIC, anon, authenticated;

-- A caller can retrieve an asset ID only when the same visibility predicate
-- used by the signer permits the image.
CREATE OR REPLACE FUNCTION private.current_avatar_asset_id(p_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT a.id
  FROM public.image_assets a
  WHERE a.owner_id = p_user_id
    AND a.kind = 'avatar'
    AND a.status = 'ready'
    AND private.can_view_avatar(p_user_id)
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.current_avatar_asset_id(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.current_avatar_asset_id(uuid) TO authenticated;

-- Admin access remains available for non-avatar moderation paths, but never
-- bypasses the explicit avatar audience rule.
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

  SELECT * INTO v_asset
  FROM public.image_assets
  WHERE id = p_asset_id;

  IF NOT FOUND OR v_asset.status <> 'ready' THEN
    RETURN false;
  END IF;

  IF v_asset.kind = 'avatar' THEN
    RETURN private.can_view_avatar(v_asset.owner_id);
  END IF;

  IF private.is_platform_admin() THEN
    RETURN true;
  END IF;

  IF private.is_hidden_forum_author(v_asset.owner_id) THEN
    RETURN false;
  END IF;

  IF v_asset.kind = 'forum_image' THEN
    IF EXISTS (
      SELECT 1
      FROM public.forums f
      WHERE f.banner_image_asset_id = v_asset.id
        AND f.archived_at IS NULL
    ) THEN
      RETURN true;
    END IF;
    RETURN private.is_forum_member(v_asset.scope_id);
  END IF;

  IF v_asset.kind = 'chat_media' THEN
    IF NOT private.is_active_conversation_member(v_asset.scope_id) THEN
      RETURN false;
    END IF;
    IF private.is_blocked_between(auth.uid(), v_asset.owner_id) THEN
      RETURN false;
    END IF;
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.can_view_image_asset(uuid) FROM PUBLIC, anon, authenticated;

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
    SELECT * INTO v_asset
    FROM public.image_assets
    WHERE image_assets.id = v_requested;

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

DROP FUNCTION IF EXISTS public.search_user_by_username(text);
CREATE FUNCTION public.search_user_by_username(p_username text)
RETURNS TABLE (
  id uuid,
  username text,
  display_name text,
  avatar_seed text,
  avatar_asset_id uuid
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth_id uuid := auth.uid();
  v_clean text;
BEGIN
  IF v_auth_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  v_clean := lower(trim(coalesce(p_username, '')));
  IF length(v_clean) = 0 THEN
    RETURN;
  END IF;

  IF NOT private.check_rate_limit('search_m:' || v_auth_id::text, 30, interval '60 seconds')
     OR NOT private.check_rate_limit('search_d:' || v_auth_id::text, 500, interval '24 hours') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT p.id, p.username, p.display_name, p.avatar_seed,
         private.current_avatar_asset_id(p.id)
  FROM public.profiles p
  WHERE p.username = v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.search_user_by_username(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_user_by_username(text) TO authenticated;

DROP FUNCTION IF EXISTS public.search_users_by_prefix(text);
CREATE FUNCTION public.search_users_by_prefix(p_query text)
RETURNS TABLE (
  id uuid,
  username text,
  display_name text,
  avatar_seed text,
  avatar_asset_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_q text := lower(btrim(coalesce(p_query, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;
  IF length(v_q) < 2 THEN
    RETURN;
  END IF;
  IF NOT private.check_rate_limit('user_prefix:' || auth.uid()::text, 30, interval '60 seconds') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT p.id, p.username, p.display_name, p.avatar_seed,
         private.current_avatar_asset_id(p.id)
  FROM public.profiles p
  WHERE p.username LIKE v_q || '%'
    AND p.id <> auth.uid()
  ORDER BY p.username
  LIMIT 10;
END;
$$;

REVOKE ALL ON FUNCTION public.search_users_by_prefix(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_users_by_prefix(text) TO authenticated;

DROP FUNCTION IF EXISTS public.list_conversations();
CREATE FUNCTION public.list_conversations()
RETURNS TABLE (
  conversation_id uuid,
  created_at timestamptz,
  kind text,
  title text,
  description text,
  created_by uuid,
  other_user_id uuid,
  other_username text,
  other_display_name text,
  other_avatar_seed text,
  other_avatar_asset_id uuid,
  member_count bigint,
  last_message_id uuid,
  last_message_body text,
  last_message_sender_id uuid,
  last_message_created_at timestamptz,
  unread_count bigint,
  other_last_read_at timestamptz,
  other_last_delivered_at timestamptz
)
LANGUAGE sql
SECURITY INVOKER
STABLE
SET search_path = public, private, pg_temp
AS $$
  SELECT c.id, c.created_at, c.kind, c.title, c.description, c.created_by,
    other_p.id, other_p.username, other_p.display_name, other_p.avatar_seed,
    private.current_avatar_asset_id(other_p.id),
    (SELECT count(*) FROM public.conversation_members cm2
      WHERE cm2.conversation_id = c.id AND cm2.removed_at IS NULL),
    lm.id, substring(lm.body FROM 1 FOR 100), lm.sender_id, lm.created_at,
    coalesce(unread.count, 0),
    receipts.last_read_at, receipts.last_delivered_at
  FROM public.conversation_members cm
  JOIN public.conversations c ON c.id = cm.conversation_id
  LEFT JOIN LATERAL (
    SELECT p.id, p.username, p.display_name, p.avatar_seed
    FROM public.conversation_members ocm
    JOIN public.profiles p ON p.id = ocm.user_id
    WHERE ocm.conversation_id = c.id
      AND ocm.user_id <> cm.user_id
      AND ocm.removed_at IS NULL
    LIMIT 1
  ) other_p ON c.kind = 'direct'
  LEFT JOIN LATERAL (
    SELECT m.id, m.body, m.sender_id, m.created_at
    FROM public.messages m
    WHERE m.conversation_id = c.id
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 1
  ) lm ON true
  LEFT JOIN LATERAL (
    SELECT least(count(*), 100) AS count
    FROM (
      SELECT 1 FROM public.messages m
      WHERE m.conversation_id = c.id
        AND m.sender_id <> cm.user_id
        AND m.created_at > cm.last_read_at
      LIMIT 100
    ) sub
  ) unread ON true
  LEFT JOIN LATERAL (
    SELECT max(ocm.last_read_at) AS last_read_at,
           max(ocm.last_delivered_at) AS last_delivered_at
    FROM public.conversation_members ocm
    WHERE ocm.conversation_id = c.id
      AND ocm.user_id <> cm.user_id
      AND ocm.removed_at IS NULL
  ) receipts ON true
  WHERE cm.user_id = auth.uid()
    AND cm.removed_at IS NULL
  ORDER BY coalesce(lm.created_at, c.created_at) DESC;
$$;

REVOKE ALL ON FUNCTION public.list_conversations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_conversations() TO authenticated;

DROP FUNCTION IF EXISTS public.list_group_members(uuid);
CREATE FUNCTION public.list_group_members(p_conversation_id uuid)
RETURNS TABLE (
  user_id uuid,
  username text,
  display_name text,
  avatar_seed text,
  avatar_asset_id uuid,
  role text,
  joined_at timestamptz,
  last_read_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT p.id, p.username, p.display_name, p.avatar_seed,
         private.current_avatar_asset_id(p.id),
         cm.role, cm.joined_at, cm.last_read_at
  FROM public.conversation_members cm
  JOIN public.profiles p ON p.id = cm.user_id
  WHERE cm.conversation_id = p_conversation_id
    AND cm.removed_at IS NULL
    AND private.is_active_conversation_member(p_conversation_id);
$$;

REVOKE ALL ON FUNCTION public.list_group_members(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_group_members(uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.resolve_invite(text);
CREATE FUNCTION public.resolve_invite(p_code text)
RETURNS TABLE (
  username text,
  display_name text,
  avatar_seed text,
  avatar_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_caller_key text;
  v_clean_code text;
  v_user_id uuid;
  v_found boolean := false;
  v_username text := NULL;
  v_display_name text := NULL;
  v_avatar_seed text := NULL;
  v_avatar_asset_id uuid := NULL;
BEGIN
  v_caller_key := coalesce(
    auth.uid()::text,
    nullif(current_setting('request.headers', true)::json->>'x-forwarded-for', ''),
    'anon_global'
  );

  IF NOT private.check_rate_limit('resolve_inv:' || v_caller_key, 20, interval '10 minutes') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  v_clean_code := trim(p_code);
  IF v_clean_code IS NOT NULL
     AND length(v_clean_code) BETWEEN 10 AND 32
     AND v_clean_code ~ '^[23456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ]+$' THEN
    SELECT ic.user_id INTO v_user_id
    FROM private.invite_codes ic
    WHERE ic.code = v_clean_code;

    IF v_user_id IS NOT NULL THEN
      SELECT p.username, p.display_name, p.avatar_seed
      INTO v_username, v_display_name, v_avatar_seed
      FROM public.profiles p
      WHERE p.id = v_user_id;

      IF v_username IS NOT NULL THEN
        v_avatar_asset_id := private.current_avatar_asset_id(v_user_id);
        v_found := true;
      END IF;
    END IF;
  END IF;

  PERFORM extensions.digest(coalesce(v_clean_code, '') || 'constant_time_salt_thread', 'sha256');

  IF NOT v_found THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT v_username, v_display_name, v_avatar_seed, v_avatar_asset_id;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_invite(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.remove_avatar()
RETURNS TABLE (id uuid, bucket text, path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT a.id, a.bucket, a.storage_path
  FROM public.image_assets a
  WHERE a.owner_id = auth.uid()
    AND a.kind = 'avatar'
    AND a.status = 'ready';

  UPDATE public.image_assets a
  SET status = 'deleted',
      deleted_at = now(),
      storage_deleted_at = NULL
  WHERE a.owner_id = auth.uid()
    AND a.kind = 'avatar'
    AND a.status = 'ready';
END;
$$;

REVOKE ALL ON FUNCTION public.remove_avatar() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_avatar() TO authenticated;