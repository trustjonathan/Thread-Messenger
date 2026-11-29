-- Migration: 20261130020000_forum_author_display.sql
-- Contract expansion for forum author presentation.
-- Only display_name, username and avatar_seed are exposed from public.profiles.
-- Hidden/blocked authors are still removed before cursor and limit, and profile
-- RLS is not weakened; all reads are SECURITY DEFINER inside the forum RPCs.

DROP FUNCTION IF EXISTS public.list_posts(uuid, timestamptz, uuid, int);
DROP FUNCTION IF EXISTS public.get_post(uuid);
DROP FUNCTION IF EXISTS public.create_post(uuid, text, text);
DROP FUNCTION IF EXISTS public.list_comments(uuid, timestamptz, uuid, int);
DROP FUNCTION IF EXISTS public.create_comment(uuid, text);

-- list_posts — hidden authors are removed before cursor/limit.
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
  author_avatar_seed text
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
         pr.avatar_seed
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

-- get_post — hidden/deleted/archived posts are indistinguishable from missing ones.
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
  author_avatar_seed text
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
         pr.avatar_seed
  FROM public.forum_posts p
  JOIN public.forums f ON f.id = p.forum_id
  LEFT JOIN public.profiles pr ON pr.id = p.author_id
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

-- create_post — active members only, 5/hour. The same three fields keep the
-- newly created row aligned with list_posts/get_post without exposing more.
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
  comment_count bigint,
  author_display_name text,
  author_username text,
  author_avatar_seed text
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
  WITH inserted AS (
    INSERT INTO public.forum_posts (forum_id, author_id, title, body)
    VALUES (v_forum_id, v_auth, btrim(p_title), btrim(p_body))
    RETURNING forum_posts.id, forum_posts.forum_id, forum_posts.author_id,
              forum_posts.title, forum_posts.body, forum_posts.created_at,
              forum_posts.edited_at, forum_posts.deleted_at, 0::bigint AS comment_count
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
         pr.avatar_seed
  FROM inserted i
  LEFT JOIN public.profiles pr ON pr.id = i.author_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_post(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_post(uuid, text, text) TO authenticated;

-- list_comments — hidden authors removed before cursor/limit.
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
  author_avatar_seed text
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
  SELECT c.id,
         c.post_id,
         c.author_id,
         c.body,
         c.created_at,
         c.deleted_at,
         pr.display_name,
         pr.username,
         pr.avatar_seed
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

-- create_comment — active members only, 30/hour.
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
  deleted_at timestamptz,
  author_display_name text,
  author_username text,
  author_avatar_seed text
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
  WITH inserted AS (
    INSERT INTO public.forum_comments (post_id, author_id, body)
    VALUES (p_post_id, v_auth, btrim(p_body))
    RETURNING forum_comments.id, forum_comments.post_id, forum_comments.author_id,
              forum_comments.body, forum_comments.created_at, forum_comments.deleted_at
  )
  SELECT i.id,
         i.post_id,
         i.author_id,
         i.body,
         i.created_at,
         i.deleted_at,
         pr.display_name,
         pr.username,
         pr.avatar_seed
  FROM inserted i
  LEFT JOIN public.profiles pr ON pr.id = i.author_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_comment(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_comment(uuid, text) TO authenticated;
