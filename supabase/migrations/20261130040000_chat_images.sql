-- Migration: 20261130040000_chat_images.sql
-- Adds one ready chat-media asset to a message so a photo can accompany typed
-- text or stand alone as a message. The body remains non-empty for existing
-- validation and conversation previews; the UI uses the "Image" placeholder.
--
-- Forward-only migration: earlier migrations are left untouched.

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS image_asset_id uuid REFERENCES public.image_assets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS messages_image_asset_idx
  ON public.messages (image_asset_id) WHERE image_asset_id IS NOT NULL;

-- Replace the four-argument lifecycle signature; callers must opt in to the
-- image asset explicitly through the five-argument function below.
DROP FUNCTION IF EXISTS public.send_message(uuid, text, uuid, boolean);

CREATE OR REPLACE FUNCTION public.send_message(
  p_conversation_id uuid,
  p_body text,
  p_client_id uuid,
  p_is_read_once boolean DEFAULT false,
  p_image_asset_id uuid DEFAULT NULL
)
RETURNS public.messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_auth_id uuid := auth.uid();
  v_clean_body text;
  v_kind text;
  v_active_members bigint;
  v_asset public.image_assets;
  v_result public.messages;
BEGIN
  IF v_auth_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_conversation_id IS NULL OR p_body IS NULL OR p_client_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  v_clean_body := trim(p_body);
  IF length(v_clean_body) < 1 OR length(p_body) > 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
  END IF;

  IF NOT private.is_active_conversation_member(p_conversation_id) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  SELECT kind INTO v_kind FROM public.conversations WHERE id = p_conversation_id;

  -- A read-once message has a single consumer, so it is only valid for 1:1.
  IF COALESCE(p_is_read_once, false) THEN
    IF v_kind IS DISTINCT FROM 'direct' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
    END IF;
    SELECT count(*) INTO v_active_members
    FROM public.conversation_members
    WHERE conversation_id = p_conversation_id AND removed_at IS NULL;
    IF v_active_members <> 2 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- An attachment must be owned by the sender, finalized, and scoped to this
  -- conversation. This prevents attaching another user's or forum's asset.
  IF p_image_asset_id IS NOT NULL THEN
    SELECT * INTO v_asset FROM public.image_assets WHERE id = p_image_asset_id;
    IF NOT FOUND
       OR v_asset.owner_id <> v_auth_id
       OR v_asset.kind <> 'chat_media'
       OR v_asset.status <> 'ready'
       OR v_asset.scope_id IS DISTINCT FROM p_conversation_id THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Block if the caller has a block relationship with ANY active member.
  IF EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = p_conversation_id
      AND cm.removed_at IS NULL
      AND cm.user_id <> v_auth_id
      AND private.is_blocked_between(v_auth_id, cm.user_id)
  ) THEN
    RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001';
  END IF;

  IF NOT private.check_rate_limit('msg:' || v_auth_id::text, 60, interval '60 seconds') THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.messages (
    conversation_id, sender_id, client_id, body, is_read_once, image_asset_id
  )
  VALUES (
    p_conversation_id, v_auth_id, p_client_id, v_clean_body,
    COALESCE(p_is_read_once, false), p_image_asset_id
  )
  ON CONFLICT (sender_id, client_id) DO NOTHING;

  SELECT * INTO v_result
  FROM public.messages
  WHERE sender_id = v_auth_id AND client_id = p_client_id;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.send_message(uuid, text, uuid, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_message(uuid, text, uuid, boolean, uuid) TO authenticated;
