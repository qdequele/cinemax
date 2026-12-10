-- How a watch went, asked after an episode or a movie is marked watched (src/lib/watch-details.ts):
-- `reaction` now holds several feelings ('loved,funny') and movies get it too, plus where it was watched,
-- with whom, and the favourite character. Values are the app's keys; only their length is checked here,
-- so the app can offer new choices without a migration.

alter table public.library_items
  drop constraint if exists library_items_reaction_check,
  drop constraint library_items_marks,
  add column platform text check (char_length(platform) <= 20),           -- 'netflix', 'cinema', ...
  add column company text check (char_length(company) <= 20),             -- 'alone', 'friends', ...
  add column favorite_character text check (char_length(favorite_character) between 1 and 100),
  add constraint library_items_reaction_length check (char_length(reaction) <= 100),
  add constraint library_items_marks check (
    (kind <> 'show' or (reaction is null and platform is null and company is null and favorite_character is null))
    and (kind <> 'episode' or (rating is null and favorited_at is null))
  );

-- Same as before, with the new columns.
create or replace function public.push_library_items(items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
begin
  insert into public.library_items as li
    (user_id, kind, tmdb_id, show_id, added_at, watched_at, archived, removed,
     rating, favorited_at, reaction, platform, company, favorite_character, changed_at, synced_at)
  select auth.uid(), i.kind, i.tmdb_id, i.show_id, i.added_at, i.watched_at,
         coalesce(i.archived, false), coalesce(i.removed, false),
         i.rating, i.favorited_at, i.reaction, i.platform, i.company, i.favorite_character, i.changed_at, now()
  from jsonb_to_recordset(items) as i(
    kind text, tmdb_id integer, show_id integer, added_at timestamptz, watched_at timestamptz,
    archived boolean, removed boolean, rating smallint, favorited_at timestamptz, reaction text,
    platform text, company text, favorite_character text, changed_at timestamptz)
  on conflict (user_id, kind, tmdb_id) do update set
    show_id = excluded.show_id, added_at = excluded.added_at, watched_at = excluded.watched_at,
    archived = excluded.archived, removed = excluded.removed,
    rating = excluded.rating, favorited_at = excluded.favorited_at, reaction = excluded.reaction,
    platform = excluded.platform, company = excluded.company, favorite_character = excluded.favorite_character,
    changed_at = excluded.changed_at, synced_at = now()
  where li.changed_at < excluded.changed_at;
  get diagnostics n = row_count;
  return n;
end;
$$;
