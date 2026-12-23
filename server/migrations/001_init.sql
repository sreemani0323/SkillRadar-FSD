create table companies (
  id int generated always as identity primary key,
  slug text not null unique,
  name text not null
);

create table jobs (
  id int generated always as identity primary key,
  company_id int not null references companies(id),
  external_id text not null,
  title text not null,
  family text not null,
  level text,
  min_years int,
  max_years int,
  location text not null,
  cities text[] not null default '{}',
  remote boolean not null default false,
  url text not null,
  description text not null,
  posted_at timestamptz not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  closed_at timestamptz,
  content_hash text not null,
  -- Employers often post one opening several times. Only the newest copy is shown and counted.
  canonical boolean not null default true,
  search tsvector not null,
  unique (company_id, external_id)
);
-- Nearly every query is about open jobs, so the indexes only cover those.
create index jobs_search on jobs using gin (search) where closed_at is null and canonical;
create index jobs_posted on jobs (posted_at desc, id desc) where closed_at is null and canonical;
create index jobs_first_seen on jobs (first_seen) where closed_at is null and canonical;

create table job_skills (
  job_id int not null references jobs(id) on delete cascade,
  skill text not null,
  required boolean not null,
  grp int,
  primary key (job_id, skill)
);
create index job_skills_skill on job_skills (skill);

create table ingest_runs (
  id int generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sources jsonb not null default '[]',
  added int not null default 0,
  updated int not null default 0,
  closed int not null default 0
);

create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  name text not null,
  password_hash text,
  skills text[] not null default '{}',
  target_family text not null default 'backend',
  created_at timestamptz not null default now(),
  -- A guest has neither an email nor a password; a member has both.
  check ((email is null) = (password_hash is null))
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index sessions_user on sessions (user_id);

create table applications (
  id int generated always as identity primary key,
  user_id uuid not null references users(id) on delete cascade,
  job_id int references jobs(id) on delete set null,
  title text not null,
  company text not null,
  url text,
  stage text not null check (stage in ('saved','applied','interview','offer','rejected')),
  notes text not null default '',
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id)
);

create table application_events (
  id int generated always as identity primary key,
  application_id int not null references applications(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  at timestamptz not null default now()
);
create index application_events_app on application_events (application_id);

create table alerts (
  id int generated always as identity primary key,
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  filters jsonb not null,
  active boolean not null default true,
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index alerts_user on alerts (user_id);

create table notifications (
  id int generated always as identity primary key,
  user_id uuid not null references users(id) on delete cascade,
  alert_id int references alerts(id) on delete set null,
  title text not null,
  job_ids int[] not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on notifications (user_id, created_at desc);

create table news (
  id text primary key,
  title text not null,
  url text not null,
  points int not null,
  comments int not null,
  skills text[] not null default '{}',
  posted_at timestamptz not null
);

create table rate_limits (
  key text primary key,
  hits int not null,
  resets_at timestamptz not null
);
