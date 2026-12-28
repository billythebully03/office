-- Run once in Supabase → SQL Editor. The Vercel backend is the only client.
create table if not exists public.office_workspace (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.office_events (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default 'office-owner',
  title text not null,
  date date,
  weekday smallint check (weekday between 0 and 6),
  "start" text not null,
  "end" text not null,
  kind text not null default 'event',
  source text not null default 'manual',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint office_event_date_or_weekday check (date is not null or weekday is not null)
);
create index if not exists office_events_owner on public.office_events(owner_id, date, weekday);

create table if not exists public.office_exceptions (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default 'office-owner',
  event_id uuid references public.office_events(id) on delete cascade,
  title text,
  date date not null,
  created_at timestamptz not null default now(),
  unique (owner_id, event_id, date)
);

create table if not exists public.office_memory (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default 'office-owner',
  key text not null,
  content text not null,
  category text not null default 'fact',
  updated_at timestamptz not null default now(),
  unique (owner_id, key)
);

create table if not exists public.office_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default 'office-owner',
  role text not null check (role in ('user', 'agent')),
  text text not null,
  agent text,
  duration_ms integer,
  created_at timestamptz not null default now()
);
alter table public.office_messages add column if not exists duration_ms integer;
create index if not exists office_messages_recent on public.office_messages(owner_id, created_at desc);

alter table public.office_workspace enable row level security;
alter table public.office_events enable row level security;
alter table public.office_exceptions enable row level security;
alter table public.office_memory enable row level security;
alter table public.office_messages enable row level security;

revoke all on public.office_workspace, public.office_events, public.office_exceptions, public.office_memory, public.office_messages from anon, authenticated;
grant select, insert, update, delete on public.office_workspace, public.office_events, public.office_exceptions, public.office_memory, public.office_messages to service_role;
