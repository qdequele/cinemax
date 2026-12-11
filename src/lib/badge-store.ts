/**
 * The user's cards, from the local database and the curated lists (see badges.ts for the rules).
 *
 * Earned cards are kept in the `badges` table with their face, so a card once earned stays in the collection
 * even if what earned it goes away. They are uploaded with the library (cloud.ts), for the public profile.
 */
import { useQuery } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';

import { computeCards, streaks, type Card, type CardFace, type ListInput } from './badges';
import { scheduleSync } from './cloud';
import { listProgress } from './collections';
import * as store from './db';
import { meiliConfigured } from './meili';
import { queryClient, useCollections, useLibraryStatus, useListMembership } from './queries';

const local = { staleTime: 0 } as const;

/** Every card, earned or locked, in collector order, plus the current and best streaks. */
export function useCards() {
  // Read with the time it was read at, so rendering stays pure ("today" for streaks, "now" for new cards).
  const input = useQuery({
    queryKey: ['db', 'badge-input'],
    queryFn: async () => ({ ...(await store.getBadgeInput()), now: Date.now() }),
    ...local,
  });
  const kept = useQuery({ queryKey: ['db', 'badges'], queryFn: store.getEarnedBadges, ...local });
  const membership = useListMembership();
  const summaries = useCollections();
  const library = useLibraryStatus();

  const listsReady = !meiliConfigured || membership.isFetched;
  const ready = !!input.data && !!kept.data && library.ready && listsReady;

  const result = useMemo(() => {
    if (!input.data || !kept.data) return null;
    const art = new Map((summaries.data ?? []).map((s) => [s.id, s]));
    const lists: ListInput[] = (membership.data ?? []).map((l) => {
      const items = l.title_ids.map((id) => {
        const [kind, tmdb] = id.split('-');
        return { kind: kind as 'tv' | 'movie', tmdb_id: Number(tmdb) };
      });
      const p = listProgress(items, library.status);
      const s = art.get(l.id);
      return { id: l.id, category: l.category, title: l.title, total: p.total, seen: p.seen, image: s?.image_path, posters: s?.preview };
    });
    const keptById = new Map(kept.data.map((k) => [k.id, k]));
    const { now, ...history } = input.data;
    const computed = computeCards({ ...history, lists }, (id) => keptById.get(id)?.earned_at ?? now, now);

    // A kept card stays earned, with the face and date it was earned with.
    const cards: Card[] = computed.map((c) => {
      const k = keptById.get(c.id);
      if (!k) return c;
      const face = JSON.parse(k.face) as CardFace;
      return { ...c, ...face, number: c.number, earnedAt: k.earned_at, value: Math.max(c.value, c.target) };
    });
    const known = new Set(cards.map((c) => c.id));
    for (const k of kept.data) {
      if (known.has(k.id)) continue;
      const face = JSON.parse(k.face) as CardFace;
      cards.push({ ...face, earnedAt: k.earned_at, value: 1, target: 1 });
    }
    const streak = streaks(input.data.events.map((e) => e.at), now);
    return { cards, streak: { current: streak.current, best: streak.best } };
  }, [input.data, kept.data, membership.data, summaries.data, library.status]);

  return {
    ready,
    cards: result?.cards ?? [],
    earned: (result?.cards ?? []).filter((c) => c.earnedAt !== null),
    streak: result?.streak ?? { current: 0, best: 0 },
    unseen: new Set((kept.data ?? []).filter((k) => !k.seen).map((k) => k.id)),
  };
}

export const faceOf = ({ earnedAt, value, target, ...face }: Card): CardFace => face;

/** A card counts as just earned (worth showing off) when the watch that earned it is recent. */
const FRESH = 15 * 60_000;

/**
 * Keeps cards as they are earned, and opens the newest one when it was just earned by something the user
 * did. Restored history and big imports earn many old cards at once: those are kept quietly.
 */
export function useCardKeeper(enabled: boolean) {
  const { ready, cards, unseen } = useCards();
  const pathname = usePathname();
  const opening = useRef(false);

  useEffect(() => {
    if (!enabled || !ready) return;
    const kept = queryClient.getQueryData<store.EarnedBadgeRow[]>(['db', 'badges']);
    if (!kept) return;
    const keptIds = new Set(kept.map((k) => k.id));
    const fresh = cards.filter((c) => c.earnedAt !== null && !keptIds.has(c.id));
    if (fresh.length === 0) return;
    const now = Date.now();
    const quiet = fresh.length > 3;
    store
      .saveEarnedBadges(
        fresh.map((c) => ({
          id: c.id,
          earned_at: c.earnedAt!,
          face: JSON.stringify(faceOf(c)),
          seen: quiet || now - c.earnedAt! > FRESH,
        }))
      )
      .then(() => {
        scheduleSync(); // onto the public profile
        return queryClient.invalidateQueries({ queryKey: ['db', 'badges'] });
      })
      .catch((e) => console.warn('Could not keep earned cards', e));
  }, [enabled, ready, cards]);

  // Show off a card earned a moment ago, once, unless a card is already on screen.
  const next = cards.filter((c) => unseen.has(c.id)).sort((a, b) => (b.earnedAt ?? 0) - (a.earnedAt ?? 0))[0];
  useEffect(() => {
    if (!enabled || !next || opening.current || pathname.startsWith('/card')) return;
    opening.current = true;
    const t = setTimeout(() => {
      router.push({ pathname: '/card/[id]', params: { id: next.id, reveal: '1' } });
      opening.current = false;
    }, 600);
    return () => {
      clearTimeout(t);
      opening.current = false;
    };
  }, [enabled, next, pathname]);
}

export async function markCardSeen(id: string) {
  await store.markBadgesSeen([id]);
  await queryClient.invalidateQueries({ queryKey: ['db', 'badges'] });
}
