-- Message lifecycle: read-once (1:1), edit, delete-for-everyone and receipts.
--
-- Forward-only migration: earlier migrations are left untouched so already
-- applied environments remain replayable.
--
-- Delivery/read state stays conversation-level to avoid a per-message receipt
-- table: each member tracks last_delivered_at / last_read_at, and
-- list_conversations() exposes the other member's timestamps so senders can
-- render sent -> delivered -> read ticks.

-- ---------------------------------------------------------------------------
-- 1. New columns
-- ---------------------------------------------------------------------------
alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists is_read_once boolean not null default false;

alter table public.conversation_members
  add column if not exists last_delivered_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. send_message — optional read-once flag, restricted to 1:1 conversations
-- ---------------------------------------------------------------------------
drop function if exists public.send_message(uuid, text, uuid);

create or replace function public.send_message(
  p_conversation_id uuid,
  p_body text,
  p_client_id uuid,
  p_is_read_once boolean default false
)
returns public.messages
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_auth_id uuid := auth.uid();
  v_clean_body text;
  v_kind text;
  v_active_members bigint;
  v_result public.messages;
begin
  if v_auth_id is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;

  if p_conversation_id is null or p_body is null or p_client_id is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;

  v_clean_body := trim(p_body);
  if length(v_clean_body) < 1 or length(p_body) > 2000 then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;

  if not private.is_active_conversation_member(p_conversation_id) then
    raise exception 'OPERATION_FAILED' using errcode = 'P0001';
  end if;

  select kind into v_kind from public.conversations where id = p_conversation_id;

  -- A read-once message has a single consumer, so it is only valid for 1:1.
  if coalesce(p_is_read_once, false) then
    if v_kind is distinct from 'direct' then
      raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
    end if;
    select count(*) into v_active_members
    from public.conversation_members
    where conversation_id = p_conversation_id and removed_at is null;
    if v_active_members <> 2 then
      raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
    end if;
  end if;

  -- Block if the caller has a block relationship with ANY active member.
  if exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.removed_at is null
      and cm.user_id <> v_auth_id
      and private.is_blocked_between(v_auth_id, cm.user_id)
  ) then
    raise exception 'OPERATION_FAILED' using errcode = 'P0001';
  end if;

  if not private.check_rate_limit('msg:' || v_auth_id::text, 60, interval '60 seconds') then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  insert into public.messages (conversation_id, sender_id, client_id, body, is_read_once)
  values (p_conversation_id, v_auth_id, p_client_id, v_clean_body, coalesce(p_is_read_once, false))
  on conflict (sender_id, client_id) do nothing;

  select * into v_result
  from public.messages
  where sender_id = v_auth_id and client_id = p_client_id;

  return v_result;
end;
$$;

revoke all on function public.send_message(uuid, text, uuid, boolean) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, boolean) to authenticated;

-- Receipt changes live on conversation_members, so senders need those UPDATEs
-- to flip their ticks without waiting for a manual refresh.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_members'
  ) then
    alter publication supabase_realtime add table public.conversation_members;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. mark_delivered — receiver acknowledges that messages reached their device
-- ---------------------------------------------------------------------------
create or replace function public.mark_delivered(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_auth_id uuid := auth.uid();
begin
  if v_auth_id is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if p_conversation_id is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;
  if not private.is_active_conversation_member(p_conversation_id) then
    raise exception 'OPERATION_FAILED' using errcode = 'P0001';
  end if;

  update public.conversation_members
  set last_delivered_at = clock_timestamp()
  where conversation_id = p_conversation_id and user_id = v_auth_id;
end;
$$;

revoke all on function public.mark_delivered(uuid) from public, anon;
grant execute on function public.mark_delivered(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. edit_message — sender only, within 15 minutes of the original send
-- ---------------------------------------------------------------------------
create or replace function public.edit_message(p_message_id uuid, p_body text)
returns public.messages
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_auth_id uuid := auth.uid();
  v_clean_body text;
  v_message public.messages;
begin
  if v_auth_id is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if p_message_id is null or p_body is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;

  v_clean_body := trim(p_body);
  if length(v_clean_body) < 1 or length(p_body) > 2000 then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;

  select * into v_message from public.messages where id = p_message_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_message.sender_id <> v_auth_id then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if not private.is_active_conversation_member(v_message.conversation_id) then
    raise exception 'OPERATION_FAILED' using errcode = 'P0001';
  end if;
  if clock_timestamp() - v_message.created_at > interval '15 minutes' then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;

  update public.messages
  set body = v_clean_body, edited_at = clock_timestamp()
  where id = p_message_id
  returning * into v_message;

  return v_message;
end;
$$;

revoke all on function public.edit_message(uuid, text) from public, anon;
grant execute on function public.edit_message(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. delete_message — sender only, removed for every conversation member
-- ---------------------------------------------------------------------------
create or replace function public.delete_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_auth_id uuid := auth.uid();
  v_message public.messages;
begin
  if v_auth_id is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if p_message_id is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;

  select * into v_message from public.messages where id = p_message_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_message.sender_id <> v_auth_id then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if not private.is_active_conversation_member(v_message.conversation_id) then
    raise exception 'OPERATION_FAILED' using errcode = 'P0001';
  end if;

  delete from public.messages where id = p_message_id;
end;
$$;

revoke all on function public.delete_message(uuid) from public, anon;
grant execute on function public.delete_message(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. consume_read_once — receiver burns read-once messages after leaving chat
-- ---------------------------------------------------------------------------
create or replace function public.consume_read_once(p_conversation_id uuid)
returns uuid[]
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_auth_id uuid := auth.uid();
  v_last_read_at timestamptz;
  v_deleted uuid[];
begin
  if v_auth_id is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if p_conversation_id is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'P0001';
  end if;
  if not private.is_active_conversation_member(p_conversation_id) then
    raise exception 'OPERATION_FAILED' using errcode = 'P0001';
  end if;

  select last_read_at into v_last_read_at
  from public.conversation_members
  where conversation_id = p_conversation_id and user_id = v_auth_id;

  -- Only messages that arrived before the receiver's last read are consumed.
  -- Returning IDs lets the caller remove them from its local cache immediately;
  -- the realtime DELETE event handles every other connected device.
  with consumed as (
    delete from public.messages m
    where m.conversation_id = p_conversation_id
      and m.sender_id <> v_auth_id
      and m.is_read_once
      and m.created_at <= v_last_read_at
    returning m.id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into v_deleted from consumed;

  return v_deleted;
end;
$$;

revoke all on function public.consume_read_once(uuid) from public, anon;
grant execute on function public.consume_read_once(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. list_conversations — expose the other member's receipt timestamps
-- ---------------------------------------------------------------------------
drop function if exists public.list_conversations();

create or replace function public.list_conversations()
returns table(
  conversation_id uuid,
  created_at timestamptz,
  kind text,
  title text,
  description text,
  created_by uuid,
  other_user_id uuid,
  other_username text,
  other_display_name text,
  member_count bigint,
  last_message_id uuid,
  last_message_body text,
  last_message_sender_id uuid,
  last_message_created_at timestamptz,
  unread_count bigint,
  other_last_read_at timestamptz,
  other_last_delivered_at timestamptz
)
language sql
security invoker
stable
set search_path = public, private, pg_temp
as $$
  select c.id, c.created_at, c.kind, c.title, c.description, c.created_by,
    other_p.id, other_p.username, other_p.display_name,
    (select count(*) from public.conversation_members cm2 where cm2.conversation_id = c.id and cm2.removed_at is null),
    lm.id, substring(lm.body from 1 for 100), lm.sender_id, lm.created_at,
    coalesce(unread.count, 0),
    receipts.last_read_at, receipts.last_delivered_at
  from public.conversation_members cm
  join public.conversations c on c.id = cm.conversation_id
  left join lateral (
    select p.id, p.username, p.display_name
    from public.conversation_members ocm join public.profiles p on p.id = ocm.user_id
    where ocm.conversation_id = c.id and ocm.user_id <> cm.user_id and ocm.removed_at is null
    limit 1
  ) other_p on c.kind = 'direct'
  left join lateral (select m.id, m.body, m.sender_id, m.created_at from public.messages m where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 1) lm on true
  left join lateral (select least(count(*), 100) as count from (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id <> cm.user_id and m.created_at > cm.last_read_at limit 100) sub) unread on true
  left join lateral (
    select max(ocm.last_read_at) as last_read_at, max(ocm.last_delivered_at) as last_delivered_at
    from public.conversation_members ocm
    where ocm.conversation_id = c.id and ocm.user_id <> cm.user_id and ocm.removed_at is null
  ) receipts on true
  where cm.user_id = auth.uid() and cm.removed_at is null
  order by coalesce(lm.created_at, c.created_at) desc;
$$;

revoke all on function public.list_conversations() from public, anon;
grant execute on function public.list_conversations() to authenticated;
