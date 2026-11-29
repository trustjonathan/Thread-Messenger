-- Migration: 20261129000001_avatar_propagation.sql
-- Description: Expose peer avatar seeds, allow resetting to NULL, and stream
-- profile avatar changes to every connected client.

-- ---------------------------------------------------------------------------
-- 1. update_avatar_seed — an empty seed clears the avatar (stored as NULL)
-- ---------------------------------------------------------------------------
create or replace function public.update_avatar_seed(p_seed text)
returns text language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_seed text := btrim(coalesce(p_seed, ''));
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
  if length(v_seed) > 64 then raise exception 'VALIDATION_ERROR' using errcode='P0001'; end if;

  update public.profiles
     set avatar_seed = nullif(v_seed, '')
   where id = auth.uid();

  return v_seed;
end; $$;

revoke all on function public.update_avatar_seed(text) from public,anon;
grant execute on function public.update_avatar_seed(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. User search — expose the public avatar seed for new chats
-- ---------------------------------------------------------------------------
drop function if exists public.search_user_by_username(text);

create or replace function public.search_user_by_username(p_username text)
returns table(id uuid, username text, display_name text, avatar_seed text)
language plpgsql volatile security definer set search_path=public,private,pg_temp as $$
declare
  v_auth_id uuid := auth.uid();
  v_clean text;
begin
  if v_auth_id is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;

  v_clean := lower(trim(coalesce(p_username, '')));
  if length(v_clean) = 0 then return; end if;

  if not private.check_rate_limit('search_m:' || v_auth_id::text, 30, interval '60 seconds') then raise exception 'RATE_LIMITED' using errcode='P0001'; end if;
  if not private.check_rate_limit('search_d:' || v_auth_id::text, 500, interval '24 hours') then raise exception 'RATE_LIMITED' using errcode='P0001'; end if;

  return query
    select p.id, p.username, p.display_name, p.avatar_seed
      from public.profiles p
     where p.username = v_clean;
end; $$;

revoke all on function public.search_user_by_username(text) from public,anon;
grant execute on function public.search_user_by_username(text) to authenticated;

drop function if exists public.search_users_by_prefix(text);

create or replace function public.search_users_by_prefix(p_query text)
returns table(id uuid, username text, display_name text, avatar_seed text)
language plpgsql stable security definer set search_path=public,private,pg_temp as $$
declare v_q text := lower(btrim(coalesce(p_query,'')));
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
  if length(v_q) < 2 then return; end if;
  if not private.check_rate_limit('user_prefix:'||auth.uid()::text, 30, interval '60 seconds') then raise exception 'RATE_LIMITED' using errcode='P0001'; end if;
  return query
    select p.id, p.username, p.display_name, p.avatar_seed
      from public.profiles p
     where p.username like v_q || '%' and p.id <> auth.uid()
     order by p.username
     limit 10;
end; $$;

revoke all on function public.search_users_by_prefix(text) from public,anon;
grant execute on function public.search_users_by_prefix(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. list_conversations — expose the other member's avatar seed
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
  other_avatar_seed text,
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
    other_p.id, other_p.username, other_p.display_name, other_p.avatar_seed,
    (select count(*) from public.conversation_members cm2 where cm2.conversation_id = c.id and cm2.removed_at is null),
    lm.id, substring(lm.body from 1 for 100), lm.sender_id, lm.created_at,
    coalesce(unread.count, 0),
    receipts.last_read_at, receipts.last_delivered_at
  from public.conversation_members cm
  join public.conversations c on c.id = cm.conversation_id
  left join lateral (
    select p.id, p.username, p.display_name, p.avatar_seed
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

-- ---------------------------------------------------------------------------
-- 4. Realtime — stream profile updates (avatar_seed, display_name) to clients
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;
