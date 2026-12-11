/**
 * The card collection: every card by set, earned ones in colour and locked ones with how far along you are.
 * With `user`, someone else's collection from their public profile (earned cards only).
 */
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BadgeCard } from '@/components/badge-card';
import { EmptyState, Loading, T } from '@/components/ui';
import { Colors, Fonts, Spacing } from '@/constants/theme';
import { FAMILIES, progressLabel, RARITIES, type Card, type Rarity } from '@/lib/badges';
import { useCards } from '@/lib/badge-store';
import { usePublicProfile } from '@/lib/social';

const COLUMNS = 3;

export default function CardsScreen() {
  const { user } = useLocalSearchParams<{ user?: string }>();
  const insets = useSafeAreaInsets();
  const { width: screen } = useWindowDimensions();
  const cardWidth = Math.floor((screen - Spacing.lg * 2 - Spacing.md * (COLUMNS - 1)) / COLUMNS);

  const mine = useCards();
  const theirs = usePublicProfile(user ?? '');

  let cards: Card[];
  if (user) {
    if (theirs.isLoading) return <Loading />;
    cards = (theirs.data?.badges ?? [])
      .map((b) => ({ ...b.card, earnedAt: Date.parse(b.earned_at), value: 1, target: 1 }))
      .sort((a, b) => a.number - b.number);
  } else {
    if (!mine.ready && mine.cards.length === 0) return <Loading />;
    cards = mine.cards;
  }
  const earned = cards.filter((c) => c.earnedAt !== null);
  const counts = (Object.keys(RARITIES) as Rarity[]).map((r) => ({ r, n: earned.filter((c) => c.rarity === r).length }));

  const open = (c: Card) =>
    router.push({ pathname: '/card/[id]', params: user ? { id: c.id, user } : { id: c.id } });

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.xxl }}>
      <Stack.Screen options={{ title: user ? `@${user}’s cards` : 'Cards' }} />

      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm }}>
          <T style={styles.count}>{earned.length}</T>
          <T variant="caption">{user ? (earned.length === 1 ? 'card collected' : 'cards collected') : `of ${cards.length} collected`}</T>
        </View>
        <View style={styles.rarities}>
          {counts.map(({ r, n }) => (
            <View key={r} style={styles.rarity}>
              <View style={[styles.dot, { backgroundColor: RARITIES[r].color }]} />
              <T variant="caption">
                {n} {RARITIES[r].label.toLowerCase()}
              </T>
            </View>
          ))}
        </View>
        {!user ? (
          <T variant="caption">
            {mine.streak.current > 0
              ? `Current streak: ${mine.streak.current} ${mine.streak.current === 1 ? 'day' : 'days'} · best ${mine.streak.best}`
              : `Watch something today to start a streak${mine.streak.best ? ` · best ${mine.streak.best} days` : ''}.`}
          </T>
        ) : null}
      </View>

      {user && earned.length === 0 ? <EmptyState icon="badge" title="No cards yet" message={`@${user} hasn’t collected a card yet.`} /> : null}

      {FAMILIES.map((f) => {
        const set = cards.filter((c) => c.family === f.key);
        if (set.length === 0) return null;
        const got = set.filter((c) => c.earnedAt !== null).length;
        return (
          <View key={f.key} style={styles.section}>
            <View style={styles.sectionHead}>
              <T variant="section">{f.title}</T>
              {!user ? <T variant="caption">{`${got} / ${set.length}`}</T> : null}
            </View>
            <View style={styles.grid}>
              {set.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => open(c)}
                  style={({ pressed }) => [{ width: cardWidth, gap: 4 }, pressed && { opacity: 0.75, transform: [{ scale: 0.97 }] }]}
                  accessibilityRole="button">
                  <BadgeCard face={c} width={cardWidth} earnedAt={c.earnedAt} locked={c.earnedAt === null} shine={false} />
                  {c.earnedAt === null ? (
                    <T variant="caption" numberOfLines={1} style={{ fontSize: 11 }}>
                      {progressLabel(c).replace('Best run: ', '')}
                    </T>
                  ) : null}
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, gap: Spacing.sm },
  count: { fontFamily: Fonts.display, fontSize: 56, lineHeight: 60, color: Colors.text },
  rarities: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  rarity: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  section: { marginTop: Spacing.xl, paddingHorizontal: Spacing.lg, gap: Spacing.md },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
});
