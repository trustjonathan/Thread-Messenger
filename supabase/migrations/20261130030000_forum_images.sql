-- Migration: 20261130030000_forum_images.sql
-- Wires the existing private image buckets into forum presentation.
--   * Forum banners are public, active-forum images owned by a moderator.
--   * Posts and comments may attach one forum-scoped image.
--   * Avatar images may be shown to conversation peers and forum co-members.
-- Only stable asset ids leave the database; bytes are served by image-guard
-- signed URLs. Profile RLS is not weakened and no new profile fields leak.

ALTER TABLE public.forums
  ADD COLUMN IF NOT EXISTS banner_image_asset_id uuid REFERENCES public.image_assets(id) ON DELETE SET NULL;

ALTER TABLE public.forum_posts
  ADD COLUMN IF NOT EXISTS image_asset_id uuid REFERENCES public.image_assets(id) ON DELETE SET NULL;

ALTER TABLE public.forum_comments
  ADD COLUMN IF NOT EXISTS image_asset_id uuid REFERENCES public.image_assets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS forum_posts_image_asset_idx
  ON public.forum_posts (image_asset_id) WHERE image_asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS forum_comments_image_asset_idx
  ON public.forum_comments (image_asset_id) WHERE image_asset_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 1. Private avatar visibility helpers
-- ---------------------------------------------------------------------------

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
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.current_avatar_asset_id(uuid) FROM PUBLIC, anon, authenticated;

-- Avatars are visible to their owner, conversation peers, and active members
-- of a shared active forum. Hidden/blocked forum authors are still hidden.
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

  IF private.is_hidden_forum_author(p_owner_id) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.blocks b
    WHERE (b.blocker_id = v_auth AND b.blocked_id = p_owner_id)
       OR (b.blocker_id = p_owner_id AND b.blocked_id = v_auth)
  ) THEN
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

-- The active banner of an active forum is deliberately public. Other
-- forum_image assets remain visible only to active members of that forum.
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

  SELECT * INTO v_asset FROM public.image_assets WHERE image_assets.id = p_asset_id;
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

-- ---------------------------------------------------------------------------
-- 2. Public image read/write additions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.authorize_public_forum_banner(p_asset_ids uuid[])
RETURNS TABLE (id uuid, bucket text, path text, expires_in integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_requested uuid;
  v_asset public.image_assets;
BEGIN
  IF coalesce(array_length(p_asset_ids, 1), 0) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  FOR v_requested IN SELECT DISTINCT unnest(p_asset_ids)
  LOOP
    SELECT * INTO v_asset FROM public.image_assets WHERE image_assets.id = v_requested;
    IF FOUND
       AND v_asset.kind = 'forum_image'
       AND v_asset.status = 'ready'
       AND EXISTS (
         SELECT 1
         FROM public.forums f
         WHERE f.banner_image_asset_id = v_asset.id
           AND f.archived_at IS NULL
       ) THEN
      id := v_asset.id;
      bucket := v_asset.bucket;
      path := v_asset.storage_path;
      expires_in := (private.image_config() ->> 'signedUrlTtlSeconds')::integer;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_public_forum_banner(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_public_forum_banner(uuid[]) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_avatar_asset()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT private.current_avatar_asset_id(auth.uid());
$$;

REVOKE ALL ON FUNCTION public.get_my_avatar_asset() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_avatar_asset() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_forum_banner(p_forum_id uuid, p_image_asset_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_asset public.image_assets;
BEGIN
  IF v_auth IS NULL OR NOT private.is_forum_moderator(p_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.forums f
    WHERE f.id = p_forum_id AND f.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  IF p_image_asset_id IS NOT NULL THEN
    SELECT * INTO v_asset FROM public.image_assets WHERE public.image_assets.id = p_image_asset_id;
    IF NOT FOUND
       OR v_asset.owner_id <> v_auth
       OR v_asset.kind <> 'forum_image'
       OR v_asset.status <> 'ready'
       OR v_asset.scope_id <> p_forum_id THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.forums
  SET banner_image_asset_id = p_image_asset_id
  WHERE id = p_forum_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_forum_banner(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_forum_banner(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Forum preview/list/forum RPCs
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.get_forum_preview(text);
DROP FUNCTION IF EXISTS public.list_forums(timestamptz, uuid, int);
DROP FUNCTION IF EXISTS public.get_forum(text);

CREATE OR REPLACE FUNCTION public.get_forum_preview(p_slug text)
RETURNS TABLE (
  name text,
  slug text,
  description text,
  member_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_caller_key text;
BEGIN
  v_caller_key := coalesce(
    auth.uid()::text,
    nullif(current_setting('request.headers', true)::json->>'x-forwarded-for', ''),
    'anon_global'
  );

  IF NOT private.check_rate_limit('forum_preview:' || v_caller_key, 30, interval '10 minutes') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9-]{3,40}$' THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT f.name, f.slug, f.description,
         count(fm.user_id)::bigint AS member_count
  FROM public.forums f
  LEFT JOIN public.forum_members fm
    ON fm.forum_id = f.id AND fm.left_at IS NULL AND fm.banned_at IS NULL
  WHERE f.slug = p_slug AND f.archived_at IS NULL
  GROUP BY f.id, f.name, f.slug, f.description;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_forum_preview(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_forum_preview(text) TO anon, authenticated;

-- A signed-out visitor may read only the active banner asset id for a forum.
-- No profile fields, member data, or non-banner images are exposed here.
CREATE OR REPLACE FUNCTION public.get_forum_banner_image(p_slug text)
RETURNS TABLE (asset_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT f.banner_image_asset_id
  FROM public.forums f
  WHERE f.slug = p_slug
    AND f.archived_at IS NULL
    AND f.banner_image_asset_id IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.get_forum_banner_image(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_forum_banner_image(text) TO anon, authenticated;

-- Returns only the current uploaded avatar asset for users whose avatar the
-- caller is allowed to see. Never returns profile fields or storage paths.
CREATE OR REPLACE FUNCTION public.get_visible_avatar_assets(p_user_ids uuid[])
RETURNS TABLE (user_id uuid, asset_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_requested uuid;
  v_asset_id uuid;
BEGIN
  IF coalesce(array_length(p_user_ids, 1), 0) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  FOR v_requested IN SELECT DISTINCT unnest(p_user_ids)
  LOOP
    v_asset_id := private.current_avatar_asset_id(v_requested);
    IF v_asset_id IS NOT NULL AND private.can_view_avatar(v_requested) THEN
      user_id := v_requested;
      asset_id := v_asset_id;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.get_visible_avatar_assets(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_visible_avatar_assets(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_forums(
  p_cursor_created_at timestamptz DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL,
  p_limit int DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  slug text,
  name text,
  description text,
  created_at timestamptz,
  member_count bigint,
  is_member boolean,
  can_manage_banner boolean,
  banner_image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT f.id, f.slug, f.name, f.description, f.created_at,
         count(fm.user_id)::bigint AS member_count,
         private.is_forum_member(f.id) AS is_member,
         private.is_forum_moderator(f.id) AS can_manage_banner,
         f.banner_image_asset_id
  FROM public.forums f
  LEFT JOIN public.forum_members fm
    ON fm.forum_id = f.id AND fm.left_at IS NULL AND fm.banned_at IS NULL
  WHERE f.archived_at IS NULL
    AND (
      p_cursor_created_at IS NULL
      OR (f.created_at, f.id) < (p_cursor_created_at, p_cursor_id)
    )
  GROUP BY f.id, f.slug, f.name, f.description, f.created_at, f.banner_image_asset_id
  ORDER BY f.created_at DESC, f.id DESC
  LIMIT p_limit + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.list_forums(timestamptz, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_forums(timestamptz, uuid, int) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_forum(p_slug text)
RETURNS TABLE (
  id uuid,
  slug text,
  name text,
  description text,
  created_at timestamptz,
  member_count bigint,
  is_member boolean,
  can_manage_banner boolean,
  banner_image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9-]{3,40}$' THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT f.id, f.slug, f.name, f.description, f.created_at,
         count(fm.user_id)::bigint AS member_count,
         private.is_forum_member(f.id) AS is_member,
         private.is_forum_moderator(f.id) AS can_manage_banner,
         f.banner_image_asset_id
  FROM public.forums f
  LEFT JOIN public.forum_members fm
    ON fm.forum_id = f.id AND fm.left_at IS NULL AND fm.banned_at IS NULL
  WHERE f.slug = p_slug AND f.archived_at IS NULL
  GROUP BY f.id, f.slug, f.name, f.description, f.created_at, f.banner_image_asset_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_forum(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_forum(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Post and comment RPCs with image ids and visible avatar asset ids
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.list_posts(uuid, timestamptz, uuid, int);
DROP FUNCTION IF EXISTS public.get_post(uuid);
DROP FUNCTION IF EXISTS public.create_post(uuid, text, text, uuid);
DROP FUNCTION IF EXISTS public.create_post(uuid, text, text);
DROP FUNCTION IF EXISTS public.list_comments(uuid, timestamptz, uuid, int);
DROP FUNCTION IF EXISTS public.create_comment(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.create_comment(uuid, text);

CREATE OR REPLACE FUNCTION public.list_posts(
  p_forum_id uuid,
  p_cursor_created_at timestamptz DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL,
  p_limit int DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  forum_id uuid,
  author_id uuid,
  title text,
  body text,
  created_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  comment_count bigint,
  author_display_name text,
  author_username text,
  author_avatar_seed text,
  author_avatar_asset_id uuid,
  image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.forums f
    WHERE f.id = p_forum_id AND f.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT p.id,
         p.forum_id,
         p.author_id,
         p.title,
         p.body,
         p.created_at,
         p.edited_at,
         p.deleted_at,
         (
           SELECT count(*)::bigint
           FROM public.forum_comments c
           WHERE c.post_id = p.id
             AND c.deleted_at IS NULL
             AND NOT private.is_hidden_forum_author(c.author_id)
         ) AS comment_count,
         pr.display_name,
         pr.username,
         pr.avatar_seed,
         private.current_avatar_asset_id(p.author_id) AS author_avatar_asset_id,
         p.image_asset_id
  FROM public.forum_posts p
  LEFT JOIN public.profiles pr ON pr.id = p.author_id
  WHERE p.forum_id = p_forum_id
    AND p.deleted_at IS NULL
    AND NOT private.is_hidden_forum_author(p.author_id)
    AND (
      p_cursor_created_at IS NULL
      OR (p.created_at, p.id) < (p_cursor_created_at, p_cursor_id)
    )
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT p_limit + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.list_posts(uuid, timestamptz, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_posts(uuid, timestamptz, uuid, int) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_post(p_post_id uuid)
RETURNS TABLE (
  id uuid,
  forum_id uuid,
  author_id uuid,
  title text,
  body text,
  created_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  comment_count bigint,
  author_display_name text,
  author_username text,
  author_avatar_seed text,
  author_avatar_asset_id uuid,
  image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id,
         p.forum_id,
         p.author_id,
         p.title,
         p.body,
         p.created_at,
         p.edited_at,
         p.deleted_at,
         (
           SELECT count(*)::bigint
           FROM public.forum_comments c
           WHERE c.post_id = p.id
             AND c.deleted_at IS NULL
             AND NOT private.is_hidden_forum_author(c.author_id)
         ) AS comment_count,
         pr.display_name,
         pr.username,
         pr.avatar_seed,
         private.current_avatar_asset_id(p.author_id) AS author_avatar_asset_id,
         p.image_asset_id
  FROM public.forum_posts p
  JOIN public.forums f ON f.id = p.forum_id
  LEFT JOIN public.profiles pr ON pr.id = p.author_id
  WHERE p.id = p_post_id
    AND p.deleted_at IS NULL
    AND f.archived_at IS NULL
    AND NOT private.is_hidden_forum_author(p.author_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_post(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_post(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_post(
  p_forum_id uuid,
  p_title text,
  p_body text,
  p_image_asset_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  forum_id uuid,
  author_id uuid,
  title text,
  body text,
  created_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  comment_count bigint,
  author_display_name text,
  author_username text,
  author_avatar_seed text,
  author_avatar_asset_id uuid,
  image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
  v_image_asset_id uuid;
BEGIN
  IF NOT private.check_rate_limit('forum_post:' || v_auth::text || ':' || p_forum_id::text, 5, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120
     OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  SELECT f.id INTO v_forum_id
  FROM public.forums f
  WHERE f.id = p_forum_id AND f.archived_at IS NULL;

  IF v_forum_id IS NULL OR NOT private.is_forum_member(v_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  IF p_image_asset_id IS NOT NULL THEN
    SELECT a.id INTO v_image_asset_id
    FROM public.image_assets a
    WHERE a.id = p_image_asset_id
      AND a.owner_id = v_auth
      AND a.kind = 'forum_image'
      AND a.status = 'ready'
      AND a.scope_id = v_forum_id;
    IF v_image_asset_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN QUERY
  WITH inserted AS (
    INSERT INTO public.forum_posts (forum_id, author_id, title, body, image_asset_id)
    VALUES (v_forum_id, v_auth, btrim(p_title), btrim(p_body), v_image_asset_id)
    RETURNING forum_posts.id, forum_posts.forum_id, forum_posts.author_id,
              forum_posts.title, forum_posts.body, forum_posts.created_at,
              forum_posts.edited_at, forum_posts.deleted_at,
              forum_posts.image_asset_id, 0::bigint AS comment_count
  )
  SELECT i.id,
         i.forum_id,
         i.author_id,
         i.title,
         i.body,
         i.created_at,
         i.edited_at,
         i.deleted_at,
         i.comment_count,
         pr.display_name,
         pr.username,
         pr.avatar_seed,
         private.current_avatar_asset_id(i.author_id) AS author_avatar_asset_id,
         i.image_asset_id
  FROM inserted i
  LEFT JOIN public.profiles pr ON pr.id = i.author_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_post(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_post(uuid, text, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_comments(
  p_post_id uuid,
  p_cursor_created_at timestamptz DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL,
  p_limit int DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  post_id uuid,
  author_id uuid,
  body text,
  created_at timestamptz,
  deleted_at timestamptz,
  author_display_name text,
  author_username text,
  author_avatar_seed text,
  author_avatar_asset_id uuid,
  image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;
  IF (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.forum_posts p
    JOIN public.forums f ON f.id = p.forum_id
    WHERE p.id = p_post_id
      AND p.deleted_at IS NULL
      AND f.archived_at IS NULL
      AND NOT private.is_hidden_forum_author(p.author_id)
  ) THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT c.id,
         c.post_id,
         c.author_id,
         c.body,
         c.created_at,
         c.deleted_at,
         pr.display_name,
         pr.username,
         pr.avatar_seed,
         private.current_avatar_asset_id(c.author_id) AS author_avatar_asset_id,
         c.image_asset_id
  FROM public.forum_comments c
  LEFT JOIN public.profiles pr ON pr.id = c.author_id
  WHERE c.post_id = p_post_id
    AND c.deleted_at IS NULL
    AND NOT private.is_hidden_forum_author(c.author_id)
    AND (
      p_cursor_created_at IS NULL
      OR (c.created_at, c.id) < (p_cursor_created_at, p_cursor_id)
    )
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT p_limit + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.list_comments(uuid, timestamptz, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_comments(uuid, timestamptz, uuid, int) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_comment(
  p_post_id uuid,
  p_body text,
  p_image_asset_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  post_id uuid,
  author_id uuid,
  body text,
  created_at timestamptz,
  deleted_at timestamptz,
  author_display_name text,
  author_username text,
  author_avatar_seed text,
  author_avatar_asset_id uuid,
  image_asset_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
  v_image_asset_id uuid;
BEGIN
  IF NOT private.check_rate_limit('forum_comment:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  IF p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  SELECT p.forum_id INTO v_forum_id
  FROM public.forum_posts p
  JOIN public.forums f ON f.id = p.forum_id
  WHERE p.id = p_post_id
    AND p.deleted_at IS NULL
    AND f.archived_at IS NULL
    AND NOT private.is_hidden_forum_author(p.author_id);

  IF v_forum_id IS NULL OR NOT private.is_forum_member(v_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  IF p_image_asset_id IS NOT NULL THEN
    SELECT a.id INTO v_image_asset_id
    FROM public.image_assets a
    WHERE a.id = p_image_asset_id
      AND a.owner_id = v_auth
      AND a.kind = 'forum_image'
      AND a.status = 'ready'
      AND a.scope_id = v_forum_id;
    IF v_image_asset_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN QUERY
  WITH inserted AS (
    INSERT INTO public.forum_comments (post_id, author_id, body, image_asset_id)
    VALUES (p_post_id, v_auth, btrim(p_body), v_image_asset_id)
    RETURNING forum_comments.id, forum_comments.post_id, forum_comments.author_id,
              forum_comments.body, forum_comments.created_at,
              forum_comments.deleted_at, forum_comments.image_asset_id
  )
  SELECT i.id,
         i.post_id,
         i.author_id,
         i.body,
         i.created_at,
         i.deleted_at,
         pr.display_name,
         pr.username,
         pr.avatar_seed,
         private.current_avatar_asset_id(i.author_id) AS author_avatar_asset_id,
         i.image_asset_id
  FROM inserted i
  LEFT JOIN public.profiles pr ON pr.id = i.author_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_comment(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_comment(uuid, text, uuid) TO authenticated;
