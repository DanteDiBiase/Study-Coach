-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- One row per user holding their whole planner (tasks, courses, time log, settings).

create table if not exists public.planner_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.planner_state enable row level security;

-- Each signed-in user can only see and change their own planner.
create policy "Read own planner" on public.planner_state
  for select using (auth.uid() = user_id);

create policy "Create own planner" on public.planner_state
  for insert with check (auth.uid() = user_id);

create policy "Update own planner" on public.planner_state
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
