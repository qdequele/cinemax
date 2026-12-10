-- Cinemax social backend: profiles, each user's titles, mutual friendships and friend recommendations.
-- Episode-level progress stays in the app's local SQLite; Supabase holds one row per user and title.

-- ---------- Profiles ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_]{3,20}$'), -- lowercase only, so lookups lowercase the input
  display_name text check (char_length(display_name) <= 50),
  bio text check (char_length(bio) <= 280),
  avatar_url text,
  watchlist_public boolean not null default false,
  created_at timestamptz not null default now()
);

-- Every new account gets an empty profile; the app asks for a username on first sign-in.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

create policy "Profiles are public" on public.profiles
  for select using (true);
create policy "Users edit their own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- ---------- Titles (shared cache of TMDB metadata, so profiles render without a TMDB key) ----------

create table public.titles (
  id text primary key check (id ~ '^(tv|movie):[0-9]+$'), -- 'tv:95396', 'movie:27205'
  kind text not null check (kind in ('tv', 'movie')),
  tmdb_id integer not null,
  name text not null,
  poster_path text,
  backdrop_path text,
  year smallint,
  updated_at timestamptz not null default now(),
  unique (kind, tmdb_id)
);

alter table public.titles enable row level security;

create policy "Titles are public" on public.titles
  for select using (true);
create policy "Signed-in users add titles" on public.titles
  for insert to authenticated with check (true);
create policy "Signed-in users refresh titles" on public.titles
  for update to authenticated using (true) with check (true);

-- ---------- Each user's titles ----------

create table public.user_titles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  title_id text not null references public.titles (id),
  status text not null check (status in ('watchlist', 'watching', 'seen')),
  favorite_rank smallint check (favorite_rank between 1 and 10), -- position in "best of", null if not a favourite
  episodes_watched integer,
  episodes_total integer,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, title_id)
);

create index user_titles_recent on public.user_titles (user_id, last_activity_at desc);

alter table public.user_titles enable row level security;

-- Seen and watching titles are public; the watchlist only when its owner made it public.
create policy "Read public titles of a user" on public.user_titles
  for select using (
    auth.uid() = user_id
    or status <> 'watchlist'
    or exists (select 1 from public.profiles p where p.id = user_id and p.watchlist_public)
  );
create policy "Users manage their own titles" on public.user_titles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- Friendships (mutual: request, then accept) ----------

create table public.friendships (
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (user_a, user_b),
  check (user_a < user_b), -- one row per pair, whoever asked
  check (requested_by in (user_a, user_b))
);

create index friendships_user_b on public.friendships (user_b);

alter table public.friendships enable row level security;

create policy "See your own friendships" on public.friendships
  for select using (auth.uid() in (user_a, user_b));
create policy "Send a friend request" on public.friendships
  for insert with check (auth.uid() = requested_by and status = 'pending' and accepted_at is null);
-- Only the person who received the request can accept it.
create policy "Accept a request sent to you" on public.friendships
  for update using (auth.uid() in (user_a, user_b) and auth.uid() <> requested_by)
  with check (status = 'accepted');
create policy "Decline or unfriend" on public.friendships
  for delete using (auth.uid() in (user_a, user_b));

create function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.user_a = least(a, b) and f.user_b = greatest(a, b) and f.status = 'accepted'
  );
$$;

-- ---------- Recommendations between friends ----------

create table public.recommendations (
  id bigint generated always as identity primary key,
  from_user uuid not null references public.profiles (id) on delete cascade,
  to_user uuid not null references public.profiles (id) on delete cascade,
  title_id text not null references public.titles (id),
  message text check (char_length(message) <= 280),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (from_user <> to_user),
  unique (from_user, to_user, title_id)
);

create index recommendations_inbox on public.recommendations (to_user, created_at desc);

alter table public.recommendations enable row level security;

create policy "See recommendations you sent or received" on public.recommendations
  for select using (auth.uid() in (from_user, to_user));
create policy "Recommend to a friend" on public.recommendations
  for insert with check (auth.uid() = from_user and public.are_friends(from_user, to_user) and read_at is null);
create policy "Mark a recommendation as read" on public.recommendations
  for update using (auth.uid() = to_user) with check (auth.uid() = to_user);
create policy "Delete a recommendation" on public.recommendations
  for delete using (auth.uid() in (from_user, to_user));

-- ---------- Public profile in one call ----------

-- Returns the profile plus its favourites, current shows, recent activity and (if public) watchlist.
create function public.public_profile(p_username text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with p as (select * from public.profiles where username = lower(p_username)),
  t as (
    select ut.*, ti.kind, ti.tmdb_id, ti.name, ti.poster_path, ti.year
    from public.user_titles ut join public.titles ti on ti.id = ut.title_id
    where ut.user_id = (select id from p)
  )
  select case when not exists (select 1 from p) then null else jsonb_build_object(
    'profile', (select to_jsonb(p) - 'created_at' from p),
    'favorites', coalesce((select jsonb_agg(to_jsonb(t) order by favorite_rank) from t where favorite_rank is not null), '[]'),
    'watching', coalesce((select jsonb_agg(to_jsonb(t) order by last_activity_at desc) from t where status = 'watching'), '[]'),
    'recent', coalesce((select jsonb_agg(x order by x->>'last_activity_at' desc) from (
        select to_jsonb(t) as x from t where status = 'seen' order by last_activity_at desc limit 20) r), '[]'),
    'watchlist', coalesce((select jsonb_agg(to_jsonb(t) order by created_at desc) from t where status = 'watchlist'), '[]')
  ) end;
$$;
