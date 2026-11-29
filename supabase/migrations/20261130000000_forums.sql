-- Migration: 20261130000000_forums.sql
-- Forums feature — schema, hardened RLS, private helpers, and SECURITY DEFINER RPCs.
-- Written with the Thread contract-first / hardened SQL rules:
--   * RLS enabled on every new table.
--   * Client writes only through SECURITY DEFINER RPCs.
--   * Every RPC and helper pins search_path = public, private, pg_temp.
--   * REVOKE/GRANT are colocated with each object.
--   * Helpers live in the private schema.
--   * Rate limiting goes through private.check_rate_limit.
--   * Authorization failures use generic OPERATION_FAILED / NOT_FOUND / FORUM_UNAVAILABLE.

-- ---------------------------------------------------------------------------
-- 1. Platform admins (private, no client access)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.platform_admins ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.platform_admins FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Public forum tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 280),
  created_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.forum_members (
  forum_id uuid NOT NULL REFERENCES public.forums(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner', 'moderator', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  banned_at timestamptz,
  left_at timestamptz,
  PRIMARY KEY (forum_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.forum_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  forum_id uuid NOT NULL REFERENCES public.forums(id) ON DELETE RESTRICT,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.forum_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.forum_posts(id) ON DELETE RESTRICT,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.forum_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('post', 'comment')),
  target_id uuid NOT NULL,
  forum_id uuid NOT NULL REFERENCES public.forums(id) ON DELETE RESTRICT,
  text_snapshot text NOT NULL CHECK (char_length(btrim(text_snapshot)) BETWEEN 1 AND 2000),
  author_id_snapshot uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  CHECK (
    (status = 'open' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR (status IN ('actioned', 'dismissed') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS forums_created_at_id_idx
  ON public.forums (created_at DESC, id DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS forum_members_active_user_idx
  ON public.forum_members (user_id, forum_id)
  WHERE left_at IS NULL AND banned_at IS NULL;

CREATE INDEX IF NOT EXISTS forum_posts_forum_created_idx
  ON public.forum_posts (forum_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS forum_comments_post_created_idx
  ON public.forum_comments (post_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS forum_reports_forum_status_idx
  ON public.forum_reports (forum_id, status, created_at DESC);

REVOKE ALL ON TABLE public.forums FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.forum_members FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.forum_posts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.forum_comments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.forum_reports FROM PUBLIC, anon, authenticated;

-- Reads are allowed through RLS; no write grants are ever given to client roles.
GRANT SELECT ON TABLE public.forums TO authenticated;
GRANT SELECT ON TABLE public.forum_members TO authenticated;
GRANT SELECT ON TABLE public.forum_posts TO authenticated;
GRANT SELECT ON TABLE public.forum_comments TO authenticated;
GRANT SELECT ON TABLE public.forum_reports TO authenticated;

ALTER TABLE public.forums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_reports ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Private helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.platform_admins
    WHERE user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION private.is_platform_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated;

CREATE OR REPLACE FUNCTION private.is_forum_owner(p_forum_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forum_members
    WHERE forum_id = p_forum_id
      AND user_id = auth.uid()
      AND role = 'owner'
      AND left_at IS NULL
      AND banned_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION private.is_forum_owner(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_forum_owner(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.is_forum_moderator(p_forum_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forum_members
    WHERE forum_id = p_forum_id
      AND user_id = auth.uid()
      AND role IN ('owner', 'moderator')
      AND left_at IS NULL
      AND banned_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION private.is_forum_moderator(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_forum_moderator(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.is_forum_member(p_forum_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forum_members
    WHERE forum_id = p_forum_id
      AND user_id = auth.uid()
      AND left_at IS NULL
      AND banned_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION private.is_forum_member(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_forum_member(uuid) TO authenticated;

-- Internal only: no client role gets EXECUTE. Used by SECURITY DEFINER RPCs.
CREATE OR REPLACE FUNCTION private.is_hidden_forum_author(p_author_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT p_author_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.blocks
    WHERE (blocker_id = auth.uid() AND blocked_id = p_author_id)
       OR (blocker_id = p_author_id AND blocked_id = auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION private.is_hidden_forum_author(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS policies (read-only; writes are RPC-only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS forums_select_active ON public.forums;
CREATE POLICY forums_select_active ON public.forums
  FOR SELECT TO authenticated
  USING (archived_at IS NULL);

DROP POLICY IF EXISTS forum_members_select_scoped ON public.forum_members;
CREATE POLICY forum_members_select_scoped ON public.forum_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR private.is_forum_moderator(forum_id)
    OR private.is_forum_owner(forum_id)
    OR private.is_platform_admin()
  );

DROP POLICY IF EXISTS forum_posts_select_visible ON public.forum_posts;
CREATE POLICY forum_posts_select_visible ON public.forum_posts
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.forums f
      WHERE f.id = forum_id AND f.archived_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.blocks b
      WHERE (b.blocker_id = auth.uid() AND b.blocked_id = author_id)
         OR (b.blocker_id = author_id AND b.blocked_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS forum_comments_select_visible ON public.forum_comments;
CREATE POLICY forum_comments_select_visible ON public.forum_comments
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.forum_posts p
      JOIN public.forums f ON f.id = p.forum_id
      WHERE p.id = post_id
        AND p.deleted_at IS NULL
        AND f.archived_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.blocks b
      WHERE (b.blocker_id = auth.uid() AND b.blocked_id = author_id)
         OR (b.blocker_id = author_id AND b.blocked_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS forum_reports_select_moderators ON public.forum_reports;
CREATE POLICY forum_reports_select_moderators ON public.forum_reports
  FOR SELECT TO authenticated
  USING (
    private.is_platform_admin()
    OR private.is_forum_owner(forum_id)
    OR private.is_forum_moderator(forum_id)
  );

-- ---------------------------------------------------------------------------
-- 5. Public RPCs
-- ---------------------------------------------------------------------------

-- 5.1 get_forum_preview(slug) — anon + authenticated, exactly four fields.
CREATE OR REPLACE FUNCTION public.get_forum_preview(p_slug text)
RETURNS TABLE (name text, slug text, description text, member_count bigint)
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
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9-]{3,40}$' THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING errcode = 'P0001';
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
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_forum_preview(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_forum_preview(text) TO anon, authenticated;

-- 5.2 list_forums — authenticated, keyset cursor, newest first.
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
  is_member boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;
  IF (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  SELECT f.id, f.slug, f.name, f.description, f.created_at,
         count(fm.user_id)::bigint AS member_count,
         private.is_forum_member(f.id) AS is_member
  FROM public.forums f
  LEFT JOIN public.forum_members fm
    ON fm.forum_id = f.id AND fm.left_at IS NULL AND fm.banned_at IS NULL
  WHERE f.archived_at IS NULL
    AND (
      p_cursor_created_at IS NULL
      OR (f.created_at, f.id) < (p_cursor_created_at, p_cursor_id)
    )
  GROUP BY f.id, f.slug, f.name, f.description, f.created_at
  ORDER BY f.created_at DESC, f.id DESC
  LIMIT p_limit + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.list_forums(timestamptz, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_forums(timestamptz, uuid, int) TO authenticated;

-- 5.3 get_forum — authenticated, by immutable slug.
CREATE OR REPLACE FUNCTION public.get_forum(p_slug text)
RETURNS TABLE (
  id uuid,
  slug text,
  name text,
  description text,
  created_at timestamptz,
  member_count bigint,
  is_member boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9-]{3,40}$' THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  SELECT f.id, f.slug, f.name, f.description, f.created_at,
         count(fm.user_id)::bigint AS member_count,
         private.is_forum_member(f.id) AS is_member
  FROM public.forums f
  LEFT JOIN public.forum_members fm
    ON fm.forum_id = f.id AND fm.left_at IS NULL AND fm.banned_at IS NULL
  WHERE f.slug = p_slug AND f.archived_at IS NULL
  GROUP BY f.id, f.slug, f.name, f.description, f.created_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_forum(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_forum(text) TO authenticated;

-- 5.4 create_forum — platform admins only.
CREATE OR REPLACE FUNCTION public.create_forum(
  p_slug text,
  p_name text,
  p_description text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
BEGIN
  IF NOT private.is_platform_admin() THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_create:' || v_auth::text, 20, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9-]{3,40}$'
     OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 120
     OR p_description IS NULL OR char_length(btrim(p_description)) NOT BETWEEN 1 AND 280 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;

  INSERT INTO public.forums (slug, name, description, created_by)
  VALUES (btrim(p_slug), btrim(p_name), btrim(p_description), v_auth)
  RETURNING id INTO v_forum_id;

  INSERT INTO public.forum_members (forum_id, user_id, role)
  VALUES (v_forum_id, v_auth, 'owner');

  RETURN v_forum_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_forum(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_forum(text, text, text) TO authenticated;

-- 5.5 archive_forum — platform admins only.
CREATE OR REPLACE FUNCTION public.archive_forum(p_forum_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF NOT private.is_platform_admin() THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_archive:' || v_auth::text, 20, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forums
  SET archived_at = now()
  WHERE id = p_forum_id AND archived_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.archive_forum(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_forum(uuid) TO authenticated;

-- 5.6 promote_forum_moderator — platform admins only.
CREATE OR REPLACE FUNCTION public.promote_forum_moderator(
  p_forum_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF NOT private.is_platform_admin() THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_promote:' || v_auth::text, 20, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_members
  SET role = 'moderator'
  WHERE forum_id = p_forum_id
    AND user_id = p_user_id
    AND left_at IS NULL
    AND banned_at IS NULL
    AND role <> 'owner';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.promote_forum_moderator(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_forum_moderator(uuid, uuid) TO authenticated;

-- 5.7 join_forum — banned stays banned; rejoin resets role to member.
CREATE OR REPLACE FUNCTION public.join_forum(p_forum_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_banned_at timestamptz;
  v_left_at timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.forums WHERE id = p_forum_id AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_join:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  SELECT banned_at, left_at INTO v_banned_at, v_left_at
  FROM public.forum_members
  WHERE forum_id = p_forum_id AND user_id = v_auth;

  IF FOUND THEN
    IF v_banned_at IS NOT NULL THEN
      RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
    END IF;
    IF v_left_at IS NULL THEN
      RETURN;
    END IF;
    UPDATE public.forum_members
    SET left_at = NULL, role = 'member'
    WHERE forum_id = p_forum_id AND user_id = v_auth;
    RETURN;
  END IF;

  INSERT INTO public.forum_members (forum_id, user_id, role)
  VALUES (p_forum_id, v_auth, 'member');
END;
$$;

REVOKE ALL ON FUNCTION public.join_forum(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_forum(uuid) TO authenticated;

-- 5.8 leave_forum — owner cannot leave; left_at is soft state.
CREATE OR REPLACE FUNCTION public.leave_forum(p_forum_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF NOT private.check_rate_limit('forum_leave:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_members
  SET left_at = now()
  WHERE forum_id = p_forum_id
    AND user_id = v_auth
    AND left_at IS NULL
    AND role <> 'owner';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.leave_forum(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leave_forum(uuid) TO authenticated;

-- 5.9 list_posts — hidden authors are removed before cursor/limit.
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
  comment_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;
  IF (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.forums f
    WHERE f.id = p_forum_id AND f.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'FORUM_UNAVAILABLE' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  SELECT p.id, p.forum_id, p.author_id, p.title, p.body, p.created_at, p.edited_at, p.deleted_at,
         (
           SELECT count(*)::bigint
           FROM public.forum_comments c
           WHERE c.post_id = p.id
             AND c.deleted_at IS NULL
             AND NOT private.is_hidden_forum_author(c.author_id)
         ) AS comment_count
  FROM public.forum_posts p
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

-- 5.10 get_post — hidden/deleted/archived posts are indistinguishable from missing ones.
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
  comment_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id, p.forum_id, p.author_id, p.title, p.body, p.created_at, p.edited_at, p.deleted_at,
         (
           SELECT count(*)::bigint
           FROM public.forum_comments c
           WHERE c.post_id = p.id
             AND c.deleted_at IS NULL
             AND NOT private.is_hidden_forum_author(c.author_id)
         ) AS comment_count
  FROM public.forum_posts p
  JOIN public.forums f ON f.id = p.forum_id
  WHERE p.id = p_post_id
    AND p.deleted_at IS NULL
    AND f.archived_at IS NULL
    AND NOT private.is_hidden_forum_author(p.author_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_post(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_post(uuid) TO authenticated;

-- 5.11 create_post — active members only, 5/hour.
CREATE OR REPLACE FUNCTION public.create_post(
  p_forum_id uuid,
  p_title text,
  p_body text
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
  comment_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
BEGIN
  IF NOT private.check_rate_limit('forum_post:' || v_auth::text || ':' || p_forum_id::text, 5, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120
     OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;

  SELECT f.id INTO v_forum_id
  FROM public.forums f
  WHERE f.id = p_forum_id AND f.archived_at IS NULL;

  IF v_forum_id IS NULL OR NOT private.is_forum_member(v_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  INSERT INTO public.forum_posts (forum_id, author_id, title, body)
  VALUES (v_forum_id, v_auth, btrim(p_title), btrim(p_body))
  RETURNING forum_posts.id, forum_posts.forum_id, forum_posts.author_id,
          forum_posts.title, forum_posts.body, forum_posts.created_at,
          forum_posts.edited_at, forum_posts.deleted_at, 0::bigint;
END;
$$;

REVOKE ALL ON FUNCTION public.create_post(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_post(uuid, text, text) TO authenticated;

-- 5.12 list_comments — hidden authors removed before cursor/limit.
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
  deleted_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;
  IF (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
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
    RAISE EXCEPTION 'NOT_FOUND' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  SELECT c.id, c.post_id, c.author_id, c.body, c.created_at, c.deleted_at
  FROM public.forum_comments c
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

-- 5.13 create_comment — active members only, 30/hour.
CREATE OR REPLACE FUNCTION public.create_comment(
  p_post_id uuid,
  p_body text
)
RETURNS TABLE (
  id uuid,
  post_id uuid,
  author_id uuid,
  body text,
  created_at timestamptz,
  deleted_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
BEGIN
  IF NOT private.check_rate_limit('forum_comment:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  IF p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;

  SELECT p.forum_id INTO v_forum_id
  FROM public.forum_posts p
  JOIN public.forums f ON f.id = p.forum_id
  WHERE p.id = p_post_id
    AND p.deleted_at IS NULL
    AND f.archived_at IS NULL
    AND NOT private.is_hidden_forum_author(p.author_id);

  IF v_forum_id IS NULL OR NOT private.is_forum_member(v_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  INSERT INTO public.forum_comments (post_id, author_id, body)
  VALUES (p_post_id, v_auth, btrim(p_body))
  RETURNING forum_comments.id, forum_comments.post_id, forum_comments.author_id,
          forum_comments.body, forum_comments.created_at, forum_comments.deleted_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_comment(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_comment(uuid, text) TO authenticated;

-- 5.14 delete_post — author, moderator/owner, or platform admin; soft delete.
CREATE OR REPLACE FUNCTION public.delete_post(p_post_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
  v_author_id uuid;
BEGIN
  IF NOT private.check_rate_limit('forum_delete:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  SELECT p.forum_id, p.author_id INTO v_forum_id, v_author_id
  FROM public.forum_posts p
  WHERE p.id = p_post_id AND p.deleted_at IS NULL;

  IF v_forum_id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND' USING errcode = 'P0001';
  END IF;

  IF NOT (
    v_author_id = v_auth
    OR private.is_forum_moderator(v_forum_id)
    OR private.is_platform_admin()
  ) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_posts
  SET deleted_at = now()
  WHERE id = p_post_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_post(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_post(uuid) TO authenticated;

-- 5.15 delete_comment — same authorization model; soft delete.
CREATE OR REPLACE FUNCTION public.delete_comment(p_comment_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
  v_author_id uuid;
BEGIN
  IF NOT private.check_rate_limit('forum_delete:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  SELECT p.forum_id, c.author_id INTO v_forum_id, v_author_id
  FROM public.forum_comments c
  JOIN public.forum_posts p ON p.id = c.post_id
  WHERE c.id = p_comment_id AND c.deleted_at IS NULL;

  IF v_forum_id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND' USING errcode = 'P0001';
  END IF;

  IF NOT (
    v_author_id = v_auth
    OR private.is_forum_moderator(v_forum_id)
    OR private.is_platform_admin()
  ) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_comments
  SET deleted_at = now()
  WHERE id = p_comment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_comment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_comment(uuid) TO authenticated;

-- 5.16 report_content — overload for forum posts/comments; stores immutable snapshot.
CREATE OR REPLACE FUNCTION public.report_content(
  p_kind text,
  p_target_id uuid,
  p_forum_id uuid,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_snapshot text;
  v_author_id uuid;
  v_report_id uuid;
BEGIN
  IF p_kind NOT IN ('post', 'comment') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_report:' || v_auth::text, 10, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.forums WHERE id = p_forum_id AND archived_at IS NULL)
     OR NOT private.is_forum_member(p_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF p_kind = 'post' THEN
    SELECT p.body, p.author_id INTO v_snapshot, v_author_id
    FROM public.forum_posts p
    WHERE p.id = p_target_id AND p.forum_id = p_forum_id AND p.deleted_at IS NULL;
  ELSE
    SELECT c.body, c.author_id INTO v_snapshot, v_author_id
    FROM public.forum_comments c
    JOIN public.forum_posts p ON p.id = c.post_id
    WHERE c.id = p_target_id
      AND p.forum_id = p_forum_id
      AND c.deleted_at IS NULL
      AND p.deleted_at IS NULL;
  END IF;

  IF v_snapshot IS NULL OR private.is_hidden_forum_author(v_author_id) THEN
    RAISE EXCEPTION 'NOT_FOUND' USING errcode = 'P0001';
  END IF;

  INSERT INTO public.forum_reports (
    reporter_id, kind, target_id, forum_id, text_snapshot, author_id_snapshot, reason
  )
  VALUES (v_auth, p_kind, p_target_id, p_forum_id, v_snapshot, v_author_id, btrim(p_reason))
  RETURNING id INTO v_report_id;

  RETURN v_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.report_content(text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_content(text, uuid, uuid, text) TO authenticated;

-- 5.17 resolve_report — moderator/owner/admin only; no reopening.
CREATE OR REPLACE FUNCTION public.resolve_report(
  p_report_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_forum_id uuid;
BEGIN
  IF p_status NOT IN ('actioned', 'dismissed') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_resolve:' || v_auth::text, 20, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  SELECT forum_id INTO v_forum_id
  FROM public.forum_reports
  WHERE id = p_report_id AND status = 'open';

  IF v_forum_id IS NULL THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT (
    private.is_platform_admin()
    OR private.is_forum_owner(v_forum_id)
    OR private.is_forum_moderator(v_forum_id)
  ) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_reports
  SET status = p_status, reviewed_by = v_auth, reviewed_at = now()
  WHERE id = p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_report(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_report(uuid, text) TO authenticated;

-- 5.18 ban_forum_member — moderator/owner only; never owner or platform admin.
CREATE OR REPLACE FUNCTION public.ban_forum_member(
  p_forum_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF NOT private.is_forum_moderator(p_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_ban:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  IF p_user_id = v_auth
     OR EXISTS (SELECT 1 FROM private.platform_admins WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_members
  SET banned_at = now()
  WHERE forum_id = p_forum_id
    AND user_id = p_user_id
    AND role <> 'owner'
    AND banned_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ban_forum_member(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ban_forum_member(uuid, uuid) TO authenticated;

-- 5.19 unban_forum_member — moderator/owner only.
CREATE OR REPLACE FUNCTION public.unban_forum_member(
  p_forum_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth uuid := auth.uid();
BEGIN
  IF NOT private.is_forum_moderator(p_forum_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('forum_ban:' || v_auth::text, 30, interval '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING errcode = 'P0001';
  END IF;

  UPDATE public.forum_members
  SET banned_at = NULL
  WHERE forum_id = p_forum_id
    AND user_id = p_user_id
    AND banned_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING errcode = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.unban_forum_member(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unban_forum_member(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Idempotent seed forums
-- ---------------------------------------------------------------------------
INSERT INTO public.forums (slug, name, description, created_by)
SELECT v.slug, v.name, v.description, NULL
FROM (VALUES
  ('development', 'Development', 'Build and ship ideas together.'),
  ('coding', 'Coding', 'Talk code, tools, and debugging.'),
  ('cooking', 'Cooking', 'Recipes, kitchen wins, and questions.'),
  ('studying', 'Studying', 'Study plans, focus, and notes.'),
  ('agriculture', 'Agriculture', 'Farming, crops, and land.'),
  ('kabale-university', 'Kabale University', 'For the Kabale University community.'),
  ('thread-builders', 'Thread Builders', 'People building Thread itself.')
) AS v(slug, name, description)
WHERE NOT EXISTS (
  SELECT 1 FROM public.forums f WHERE f.slug = v.slug
);
