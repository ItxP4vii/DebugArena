-- ============================================================================
-- College Debugging Event - Supabase Postgres Schema
-- ============================================================================
-- Paste this entire script into the Supabase SQL Editor and run it.
-- All database access is performed exclusively by Next.js API routes using
-- the SUPABASE_SERVICE_ROLE_KEY. RLS is enabled on all tables with no anon
-- policies so direct browser access to Postgres is blocked by default.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. EVENT STATE (singleton row: id = 1)
-- Stores authoritative server-side event lifecycle, active round, and countdown timer.
create table if not exists public.event_state (
  id integer primary key default 1 check (id = 1),
  event_title text not null default 'College Debugging Challenge',
  status text not null default 'waiting' check (status in ('waiting', 'running', 'paused', 'ended')),
  current_round integer not null default 1 check (current_round >= 1),
  round_duration_seconds integer not null default 600 check (round_duration_seconds > 0),
  level_durations jsonb not null default '{}'::jsonb,
  round_started_at timestamptz,
  round_ends_at timestamptz,
  paused_remaining_seconds integer,
  leaderboard_visible boolean not null default true,
  admin_password_hash text,
  updated_at timestamptz not null default now()
);

-- Ensure singleton row exists
insert into public.event_state (id, event_title, status, current_round, round_duration_seconds, leaderboard_visible)
values (1, 'College Debugging Challenge', 'waiting', 1, 600, true)
on conflict (id) do nothing;

-- 2. STUDENTS
-- Stores participant identity, single-session token, disqualification state,
-- score, tie-breaker total time, and last heartbeat for lazy timeout checks.
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  roll_number text not null unique,
  team_name text,
  session_token text,
  rules_accepted boolean not null default false,
  status text not null default 'active' check (status in ('active', 'disqualified')),
  disqualification_reason text,
  disqualified_at timestamptz,
  warning_count integer not null default 0,
  score integer not null default 0,
  total_time_seconds integer not null default 0,
  last_heartbeat timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_students_roll_number on public.students (roll_number);
create index if not exists idx_students_leaderboard on public.students (status, score desc, total_time_seconds asc);
create index if not exists idx_students_heartbeat on public.students (status, last_heartbeat);

-- 3. QUESTIONS
-- Stores debugging challenges per round.
-- SECURITY: accepted_answers must NEVER be selected or returned to student clients.
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  round_number integer not null default 1 check (round_number >= 1),
  order_index integer not null default 1,
  title text not null,
  language text not null default 'python',
  buggy_code text not null,
  description text not null,
  expected_output text not null,
  accepted_answers jsonb not null default '[]'::jsonb,
  points integer not null default 100 check (points >= 0),
  max_speed_bonus integer not null default 50 check (max_speed_bonus >= 0),
  time_limit_seconds integer not null default 300 check (time_limit_seconds > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_questions_round on public.questions (round_number, order_index);

-- 4. ANSWERS
-- Tracks one answer record per (student, question). Students can retry
-- incorrect answers; once is_correct = true, the question is locked.
create table if not exists public.answers (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  round_number integer not null,
  submitted_answer text not null,
  is_correct boolean not null default false,
  points_awarded integer not null default 0,
  speed_bonus_awarded integer not null default 0,
  time_taken_seconds integer not null default 0,
  attempts integer not null default 1,
  submitted_at timestamptz not null default now(),
  unique (student_id, question_id)
);

create index if not exists idx_answers_student on public.answers (student_id);
create index if not exists idx_answers_question on public.answers (question_id);

-- 5. VIOLATIONS
-- Immutable audit trail of all anti-cheat warnings, disqualifications, and reinstatements.
create table if not exists public.violations (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  roll_number text not null,
  violation_type text not null,
  reason text not null,
  action_taken text not null check (action_taken in ('warning', 'disqualified', 'reinstated')),
  created_at timestamptz not null default now()
);

create index if not exists idx_violations_student on public.violations (student_id, created_at desc);
create index if not exists idx_violations_created on public.violations (created_at desc);

-- ============================================================================
-- ROW LEVEL SECURITY & PERMISSIONS (Defense-in-Depth)
-- ============================================================================
-- Enable RLS on all tables without public policies, and explicitly grant
-- table/sequence privileges to service_role (while revoking from anon/authenticated).
-- Only the Next.js server (using SUPABASE_SERVICE_ROLE_KEY) can read/write.
alter table public.event_state enable row level security;
alter table public.students enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;
alter table public.violations enable row level security;

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

revoke all on all tables in schema public from anon, authenticated;

