-- Full watch history, so a new phone or a reinstall gets everything back.
-- One row per followed show, watched episode and saved movie. Rows are never deleted: removing
-- something sets `removed`, so the removal reaches the user's other phones too.

create table public.library_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('show', 'episode', 'movie')),
  tmdb_id integer not null,          -- show, episode or movie id
  show_id integer,                   -- an episode's show
  added_at timestamptz,              -- shows and movies: when they were added
  watched_at timestamptz,            -- episodes and movies; null for a movie on the watchlist
  archived boolean not null default false,
  removed boolean not null default false,
  changed_at timestamptz not null,   -- when the phone made the change; the newest change wins
  synced_at timestamptz not null default now(), -- when the server got it; phones fetch what changed since
  primary key (user_id, kind, tmdb_id),
  check (kind <> 'episode' or show_id is not null)
);

create index library_items_changes on public.library_items (user_id, synced_at);

alter table public.library_items enable row level security;

create policy "Users read their own history" on public.library_items
  for select using (auth.uid() = user_id);
create policy "Users write their own history" on public.library_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Applies a phone's changes. A change older than what the server already has is ignored, so a phone that
-- was offline cannot undo what another phone did later. Returns how many rows changed.
create function public.push_library_items(items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
begin
  insert into public.library_items as li
    (user_id, kind, tmdb_id, show_id, added_at, watched_at, archived, removed, changed_at, synced_at)
  select auth.uid(), i.kind, i.tmdb_id, i.show_id, i.added_at, i.watched_at,
         coalesce(i.archived, false), coalesce(i.removed, false), i.changed_at, now()
  from jsonb_to_recordset(items) as i(
    kind text, tmdb_id integer, show_id integer, added_at timestamptz, watched_at timestamptz,
    archived boolean, removed boolean, changed_at timestamptz)
  on conflict (user_id, kind, tmdb_id) do update set
    show_id = excluded.show_id, added_at = excluded.added_at, watched_at = excluded.watched_at,
    archived = excluded.archived, removed = excluded.removed,
    changed_at = excluded.changed_at, synced_at = now()
  where li.changed_at < excluded.changed_at;
  get diagnostics n = row_count;
  return n;
end;
$$;
