-- Ratings, favourites and episode reactions, backed up with the watch history.
-- They are part of an item's row in library_items, so they follow the same rule: the newest change wins.

alter table public.library_items
  add column rating smallint check (rating between 1 and 5),   -- shows and movies: 1 to 5 stars
  add column favorited_at timestamptz,                         -- shows and movies: when made a favourite
  add column reaction text check (char_length(reaction) <= 20), -- episodes: how it felt ('loved', 'funny', ...)
  add constraint library_items_marks check (
    (kind = 'episode' or reaction is null)
    and (kind <> 'episode' or (rating is null and favorited_at is null))
  );

-- Same as before, with the three new columns.
create or replace function public.push_library_items(items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
begin
  insert into public.library_items as li
    (user_id, kind, tmdb_id, show_id, added_at, watched_at, archived, removed,
     rating, favorited_at, reaction, changed_at, synced_at)
  select auth.uid(), i.kind, i.tmdb_id, i.show_id, i.added_at, i.watched_at,
         coalesce(i.archived, false), coalesce(i.removed, false),
         i.rating, i.favorited_at, i.reaction, i.changed_at, now()
  from jsonb_to_recordset(items) as i(
    kind text, tmdb_id integer, show_id integer, added_at timestamptz, watched_at timestamptz,
    archived boolean, removed boolean, rating smallint, favorited_at timestamptz, reaction text,
    changed_at timestamptz)
  on conflict (user_id, kind, tmdb_id) do update set
    show_id = excluded.show_id, added_at = excluded.added_at, watched_at = excluded.watched_at,
    archived = excluded.archived, removed = excluded.removed,
    rating = excluded.rating, favorited_at = excluded.favorited_at, reaction = excluded.reaction,
    changed_at = excluded.changed_at, synced_at = now()
  where li.changed_at < excluded.changed_at;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The public profile's "best of" is now the user's favourites, in the order they were added, with no cap at 10.
alter table public.user_titles drop constraint if exists user_titles_favorite_rank_check;
alter table public.user_titles add constraint user_titles_favorite_rank_check check (favorite_rank >= 1);
