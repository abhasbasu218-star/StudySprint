-- StudySprint Supabase setup
-- Run this entire file in Supabase Dashboard > SQL Editor > New query.

create table if not exists public.study_sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  subject text not null,
  minutes integer not null check (minutes between 1 and 1440),
  confidence integer not null check (confidence between 1 and 5),
  notes text not null default '',
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

create index if not exists study_sessions_user_date_idx
  on public.study_sessions (user_id, date desc);

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  goal numeric not null default 10 check (goal between 1 and 168),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  exam_name text not null default '',
  exam_date date
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now()
);

create or replace function public.create_studysprint_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_username text;
begin
  chosen_username := lower(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    'student_' || left(new.id::text, 8)
  ));
  if exists (select 1 from public.profiles where username = chosen_username) then
    chosen_username := left(chosen_username, 15) || '_' || left(new.id::text, 8);
  end if;
  insert into public.profiles (user_id, username)
  values (new.id, chosen_username)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_studysprint on auth.users;
create trigger on_auth_user_created_studysprint
  after insert on auth.users
  for each row execute procedure public.create_studysprint_profile();

alter table public.study_sessions enable row level security;
alter table public.user_settings enable row level security;
alter table public.profiles enable row level security;

drop policy if exists "Users can read their own study sessions" on public.study_sessions;
create policy "Users can read their own study sessions"
  on public.study_sessions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own study sessions" on public.study_sessions;
create policy "Users can insert their own study sessions"
  on public.study_sessions for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own study sessions" on public.study_sessions;
create policy "Users can update their own study sessions"
  on public.study_sessions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own study sessions" on public.study_sessions;
create policy "Users can delete their own study sessions"
  on public.study_sessions for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own settings" on public.user_settings;
create policy "Users can read their own settings"
  on public.user_settings for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own settings" on public.user_settings;
create policy "Users can insert their own settings"
  on public.user_settings for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own settings" on public.user_settings;
create policy "Users can update their own settings"
  on public.user_settings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
