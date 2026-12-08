-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Stores each user's display name and a small profile photo.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar text,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Read own profile" on public.profiles
  for select using (auth.uid() = id);

create policy "Create own profile" on public.profiles
  for insert with check (auth.uid() = id);

create policy "Update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
