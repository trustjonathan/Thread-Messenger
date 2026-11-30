-- Migration: 20261130100001_forum_image_cleanup.sql
-- Forum images were left `ready` after a banner was replaced/removed or a post
-- or comment was deleted. They stayed member-visible and billable forever.
-- These AFTER triggers retire only assets no longer referenced by an active
-- forum banner, post, or comment. The existing cleanup scheduler removes the
-- physical object after the asset becomes a cleanup target.

CREATE OR REPLACE FUNCTION private.retire_unused_forum_image()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_asset_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'forums' THEN
    IF TG_OP = 'UPDATE'
       AND OLD.banner_image_asset_id IS DISTINCT FROM NEW.banner_image_asset_id THEN
      v_asset_id := OLD.banner_image_asset_id;
    END IF;
  ELSIF TG_TABLE_NAME IN ('forum_posts', 'forum_comments') THEN
    IF TG_OP = 'UPDATE'
       AND OLD.deleted_at IS NULL
       AND NEW.deleted_at IS NOT NULL THEN
      v_asset_id := OLD.image_asset_id;
    END IF;
  END IF;

  IF v_asset_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.forums f
       WHERE f.banner_image_asset_id = v_asset_id AND f.archived_at IS NULL
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.forum_posts p
       WHERE p.image_asset_id = v_asset_id AND p.deleted_at IS NULL
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.forum_comments c
       WHERE c.image_asset_id = v_asset_id AND c.deleted_at IS NULL
     )
  THEN
    UPDATE public.image_assets AS a
       SET status = 'deleted',
           deleted_at = now(),
           storage_deleted_at = NULL
     WHERE a.id = v_asset_id
       AND a.kind = 'forum_image'
       AND a.status = 'ready';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.retire_unused_forum_image() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS forums_retire_unused_image ON public.forums;
CREATE TRIGGER forums_retire_unused_image
  AFTER UPDATE ON public.forums
  FOR EACH ROW
  EXECUTE FUNCTION private.retire_unused_forum_image();

DROP TRIGGER IF EXISTS forum_posts_retire_unused_image ON public.forum_posts;
CREATE TRIGGER forum_posts_retire_unused_image
  AFTER UPDATE ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION private.retire_unused_forum_image();

DROP TRIGGER IF EXISTS forum_comments_retire_unused_image ON public.forum_comments;
CREATE TRIGGER forum_comments_retire_unused_image
  AFTER UPDATE ON public.forum_comments
  FOR EACH ROW
  EXECUTE FUNCTION private.retire_unused_forum_image();
