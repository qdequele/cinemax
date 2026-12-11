-- Blocking and reporting people, which App Review asks of any app where people can find and contact each other
-- (guideline 1.2). Blocking someone ends the friendship, drops their recommendations to you, and stops either of
-- you from sending the other a friend request or a recommendation. Reports are read by the app's owner in the
-- Supabase dashboard (table `reports`); nobody can read them from the app.

-- ---------- Blocks ----------

create table public.blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create index blocks_blocked on public.blocks (blocked);

alter table public.blocks enable row level security;

-- Only the person who blocked sees the block. Writes go through block_user / unblock_user.
create policy "See who you blocked" on public.blocks
  for select using ((select auth.uid()) = blocker);
create policy "Unblock" on public.blocks
  for delete using ((select auth.uid()) = blocker);

-- Whether either person blocked the other. Security definer so it sees blocks made by the other side.
create function public.is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks
    where (blocker = a and blocked = b) or (blocker = b and blocked = a)
  );
$$;

-- Blocks someone in one step: the block, the end of the friendship (or pending request), and their
-- recommendations to you.
create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to block someone.'; end if;
  if p_user is null or p_user = me then raise exception 'You can''t block yourself.'; end if;
  insert into public.blocks (blocker, blocked) values (me, p_user) on conflict do nothing;
  delete from public.friendships where user_a = least(me, p_user) and user_b = greatest(me, p_user);
  delete from public.recommendations where from_user = p_user and to_user = me;
end;
$$;

revoke execute on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

-- No friend requests and no recommendations across a block, in either direction.
drop policy "Send a friend request" on public.friendships;
create policy "Send a friend request" on public.friendships
  for insert with check (
    auth.uid() = requested_by and status = 'pending' and accepted_at is null
    and not public.is_blocked(user_a, user_b)
  );

drop policy "Recommend to a friend" on public.recommendations;
create policy "Recommend to a friend" on public.recommendations
  for insert with check (
    auth.uid() = from_user and public.are_friends(from_user, to_user) and read_at is null
    and not public.is_blocked(from_user, to_user)
  );

-- ---------- Reports ----------

create table public.reports (
  id bigint generated always as identity primary key,
  reporter uuid references public.profiles (id) on delete set null,
  reported uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate', 'impersonation', 'other')),
  details text check (char_length(details) <= 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (reporter <> reported)
);

create index reports_open on public.reports (created_at desc) where resolved_at is null;

alter table public.reports enable row level security;

-- Anyone signed in can file a report about someone else. There is no select policy: reports are read in the
-- dashboard, which bypasses row level security.
create policy "File a report" on public.reports
  for insert with check ((select auth.uid()) = reporter and resolved_at is null);
