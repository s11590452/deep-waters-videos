-- Deep Waters Grappling – run this once in Supabase: SQL Editor → New query → paste → Run.
-- BEFORE running: replace admin@example.com below (2 places) with the admin's email.

create table if not exists public.videos (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 120),
  notes         text check (char_length(notes) <= 1000),
  practice_date date not null default current_date,
  youtube_id    text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  created_at    timestamptz not null default now()
);

create index if not exists videos_practice_date_idx on public.videos (practice_date desc, created_at desc);

-- Row Level Security: everyone can read, only the admin can change anything.
alter table public.videos enable row level security;

drop policy if exists "Anyone can view videos" on public.videos;
create policy "Anyone can view videos"
  on public.videos for select
  to anon, authenticated
  using (true);

drop policy if exists "Admin can add videos" on public.videos;
create policy "Admin can add videos"
  on public.videos for insert
  to authenticated
  with check ((auth.jwt() ->> 'email') = 'deepwatersgrapplingclub@gmail.com');

drop policy if exists "Admin can delete videos" on public.videos;
create policy "Admin can delete videos"
  on public.videos for delete
  to authenticated
  using ((auth.jwt() ->> 'email') = 'deepwatersgrapplingclub@gmail.com');

-- Table permissions for the website. Newer Supabase projects don't grant these automatically.
-- The policies above still limit insert/delete to the admin email.
grant usage on schema public to anon, authenticated;
grant select on public.videos to anon, authenticated;
grant insert, delete on public.videos to authenticated;

-- Make the API notice the new table immediately.
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- Session type (Practice / Open Mat / Event / Seminar). Run this once if your
-- database was set up before December 2026. Safe to run again.
-- Uses the admin email set above.
-- ---------------------------------------------------------------------------
alter table public.videos add column if not exists session_type text not null default 'practice';
alter table public.videos drop constraint if exists videos_session_type_check;
alter table public.videos add constraint videos_session_type_check
  check (session_type in ('practice', 'openmat', 'event', 'seminar'));

drop policy if exists "Admin can update videos" on public.videos;
create policy "Admin can update videos"
  on public.videos for update
  to authenticated
  using ((auth.jwt() ->> 'email') = 'deepwatersgrapplingclub@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'deepwatersgrapplingclub@gmail.com');

grant update on public.videos to authenticated;

notify pgrst, 'reload schema';
