-- Desync Dojo — PRD 4.2: Supabase Postgres schema & Row-Level Security
-- Run in the Supabase SQL editor (or `supabase db push`).

create extension if not exists "pgcrypto";

-- 1. user_stats (Gamification HUD) ----------------------------------------
create table if not exists public.user_stats (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  xp         int         not null default 0,
  rank       text        not null default 'Netcode Cadet',
  badges     text[]      not null default '{}',
  updated_at timestamptz not null default now()
);

-- 2. mission_progress (Dojo Quests: mission_id 0, 1, or 2) ----------------
create table if not exists public.mission_progress (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  mission_id int  not null check (mission_id in (0, 1, 2)),
  solved     boolean not null default false,
  xp_earned  int  not null default 0,
  solved_at  timestamptz,
  constraint mission_progress_user_mission_unique unique (user_id, mission_id)
);

-- 3. saved_logs (Pro Mode JSON logs) ---------------------------------------
create table if not exists public.saved_logs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  title          text not null,
  first_red_tick int,
  log_json       jsonb not null,
  created_at     timestamptz not null default now()
);

create index if not exists saved_logs_user_created_idx
  on public.saved_logs (user_id, created_at desc);

-- Row-Level Security: users can only read/write rows where auth.uid() = user_id
alter table public.user_stats       enable row level security;
alter table public.mission_progress enable row level security;
alter table public.saved_logs       enable row level security;

drop policy if exists "user_stats_owner_all" on public.user_stats;
create policy "user_stats_owner_all" on public.user_stats
  for all
  using      (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "mission_progress_owner_all" on public.mission_progress;
create policy "mission_progress_owner_all" on public.mission_progress
  for all
  using      (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "saved_logs_owner_all" on public.saved_logs;
create policy "saved_logs_owner_all" on public.saved_logs
  for all
  using      (auth.uid() = user_id)
  with check (auth.uid() = user_id);
