-- Collectible cards earned by each user, shown on their public profile.
-- The phone works out which cards are earned (src/lib/badges.ts) and uploads each one once, with its face
-- (title, rarity, figure, art) so every phone and profile renders it the same way.

create table public.user_badges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge_id text not null check (length(badge_id) between 1 and 200),
  earned_at timestamptz not null,
  card jsonb not null check (jsonb_typeof(card) = 'object' and pg_column_size(card) < 4096),
  created_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

alter table public.user_badges enable row level security;

create policy "Cards are public" on public.user_badges
  for select using (true);
create policy "Users add their own cards" on public.user_badges
  for insert with check ((select auth.uid()) = user_id);
create policy "Users update their own cards" on public.user_badges
  for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete their own cards" on public.user_badges
  for delete using ((select auth.uid()) = user_id);

-- The public profile now carries the cards too, newest first.
create or replace function public.public_profile(p_username text) returns jsonb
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
    'watchlist', coalesce((select jsonb_agg(to_jsonb(t) order by created_at desc) from t where status = 'watchlist'), '[]'),
    'badges', coalesce((select jsonb_agg(jsonb_build_object('badge_id', b.badge_id, 'earned_at', b.earned_at, 'card', b.card)
        order by b.earned_at desc)
      from public.user_badges b where b.user_id = (select id from p)), '[]')
  ) end;
$$;
