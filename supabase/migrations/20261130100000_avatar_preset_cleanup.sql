-- Migration: 20261130100000_avatar_preset_cleanup.sql
-- Contract-first follow-up for preset avatar saves.
--
-- update_avatar_seed('') already stores NULL, but it did not clear an uploaded
-- photo. Saving a preset must also retire the current uploaded avatar and hand
-- its physical path to image-guard so the file is removed. This is a new
-- forward-only RPC; the historical update_avatar_seed contract is unchanged.

CREATE OR REPLACE FUNCTION public.set_avatar_seed(p_seed text)
RETURNS TABLE (id uuid, bucket text, path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_seed text := btrim(coalesce(p_seed, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF length(v_seed) > 64 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.profiles AS p
     SET avatar_seed = nullif(v_seed, '')
   WHERE p.id = auth.uid();

  RETURN QUERY
    SELECT a.id, a.bucket, a.storage_path
      FROM public.image_assets a
     WHERE a.owner_id = auth.uid()
       AND a.kind = 'avatar'
       AND a.status = 'ready';

  UPDATE public.image_assets AS a
     SET status = 'deleted',
         deleted_at = now(),
         storage_deleted_at = NULL
   WHERE a.owner_id = auth.uid()
     AND a.kind = 'avatar'
     AND a.status = 'ready';
END;
$$;

REVOKE ALL ON FUNCTION public.set_avatar_seed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_avatar_seed(text) TO authenticated;
