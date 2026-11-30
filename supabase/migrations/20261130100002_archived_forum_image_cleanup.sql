-- Migration: 20261130100002_archived_forum_image_cleanup.sql
-- Archiving a forum left its banner, post images, and comment images `ready`.
-- They stayed member/admin-visible and consumed the shared storage budget
-- forever. This forward migration retires those assets when a forum is
-- archived, and backfills forums that were already archived when it is applied.

CREATE OR REPLACE FUNCTION private.retire_archived_forum_images(p_forum_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  UPDATE public.image_assets AS a
     SET status = 'deleted',
         deleted_at = now(),
         storage_deleted_at = NULL
   WHERE a.status = 'ready'
     AND (
       a.id = (
         SELECT f.banner_image_asset_id
           FROM public.forums f
          WHERE f.id = p_forum_id
       )
       OR a.id IN (
         SELECT p.image_asset_id
           FROM public.forum_posts p
          WHERE p.forum_id = p_forum_id
            AND p.image_asset_id IS NOT NULL
       )
       OR a.id IN (
         SELECT c.image_asset_id
           FROM public.forum_comments c
           JOIN public.forum_posts p ON p.id = c.post_id
          WHERE p.forum_id = p_forum_id
            AND c.image_asset_id IS NOT NULL
       )
     );
END;
$$;

REVOKE ALL ON FUNCTION private.retire_archived_forum_images(uuid) FROM PUBLIC, anon, authenticated;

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
       AND OLD.archived_at IS NULL
       AND NEW.archived_at IS NOT NULL THEN
      PERFORM private.retire_archived_forum_images(NEW.id);
      RETURN NULL;
    END IF;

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

-- Backfill archives that predate this migration.
DO $$
DECLARE
  v_forum_id uuid;
BEGIN
  FOR v_forum_id IN SELECT id FROM public.forums WHERE archived_at IS NOT NULL
  LOOP
    PERFORM private.retire_archived_forum_images(v_forum_id);
  END LOOP;
END $$;
