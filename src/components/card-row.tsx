import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { BadgeCard } from '@/components/badge-card';
import { Icon, T } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { progressLabel, showcase, type Card } from '@/lib/badges';

const WIDTH = 132;

/**
 * A profile's cards in a row, rarest first, with a link to the whole collection. When nothing is earned yet
 * and `nudge` is on, the closest locked cards show instead, with how far along they are.
 */
export function CardRow({
  cards,
  total,
  user,
  caption,
  nudge,
}: {
  cards: Card[];
  /** All cards there are, for "12 / 60"; left out for other people. */
  total?: number;
  /** Username, for someone else's cards. */
  user?: string;
  caption?: string;
  nudge?: boolean;
}) {
  const earned = showcase(cards);
  const closest = nudge
    ? cards
        .filter((c) => c.earnedAt === null && c.target > 0)
        .sort((a, b) => b.value / b.target - a.value / a.target)
        .slice(0, 4)
    : [];
  const shown = earned.length > 0 ? earned.slice(0, 12) : closest;
  if (shown.length === 0 && !nudge) return null;

  const openAll = () => router.push(user ? { pathname: '/cards', params: { user } } : '/cards');
  const open = (c: Card) => router.push({ pathname: '/card/[id]', params: user ? { id: c.id, user } : { id: c.id } });

  return (
    <View style={{ gap: Spacing.md }}>
      <Pressable onPress={openAll} style={styles.head} accessibilityRole="button" accessibilityLabel="See all cards">
        <T variant="section">Cards</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <T variant="caption">{total ? `${earned.length} / ${total}` : `${earned.length}`}</T>
          <Icon name="chevronRight" size={12} color={Colors.textMuted} />
        </View>
      </Pressable>
      {caption ? (
        <T variant="caption" style={{ paddingHorizontal: Spacing.lg, marginTop: -Spacing.sm }}>
          {caption}
        </T>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {shown.map((c) => {
          const locked = c.earnedAt === null;
          return (
            <Pressable
              key={c.id}
              onPress={() => open(c)}
              style={({ pressed }) => [{ width: WIDTH, gap: 4 }, pressed && { opacity: 0.75, transform: [{ scale: 0.97 }] }]}>
              <BadgeCard face={c} width={WIDTH} earnedAt={c.earnedAt} locked={locked} shine={false} />
              {locked ? (
                <T variant="caption" numberOfLines={1} style={{ fontSize: 11 }}>
                  {progressLabel(c).replace('Best run: ', '')}
                </T>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: Spacing.lg },
  row: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
});
