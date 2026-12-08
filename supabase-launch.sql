-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Adds daily limits for the homework coach and lets users delete their own account.

-- 1. Daily coach usage per user (only the functions below can touch it)
create table if not exists public.coach_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null,
  count int not null default 0,
  primary key (user_id, day, kind)
);
alter table public.coach_usage enable row level security;

-- Counts one coach request and says whether the user is still under today's limit.
-- Limits: 15 photo reads and 120 tutor messages per user per day (change the numbers below if you like).
create or replace function public.use_coach(p_kind text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  lim int;
  n int;
begin
  if uid is null then
    return json_build_object('allowed', false, 'reason', 'signin');
  end if;
  lim := case p_kind when 'read' then 15 when 'chat' then 120 else 0 end;
  if lim = 0 then
    return json_build_object('allowed', false, 'reason', 'kind');
  end if;
  insert into public.coach_usage (user_id, day, kind, count)
  values (uid, current_date, p_kind, 1)
  on conflict (user_id, day, kind) do update set count = public.coach_usage.count + 1
  returning count into n;
  return json_build_object('allowed', n <= lim, 'used', n, 'limit', lim);
end;
$$;
revoke all on function public.use_coach(text) from public, anon;
grant execute on function public.use_coach(text) to authenticated;

-- 2. Let a signed-in user delete their own account.
-- Their planner, profile and usage rows are removed with it (on delete cascade).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
