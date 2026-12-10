/**
 * What the user thinks of what they watched: star ratings and favourites for shows and movies,
 * and a one-tap reaction for each watched episode.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { Button, Icon, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import type { TitleKind } from '@/lib/db';
import { useSetFavorite, useSetRating, useSetReaction } from '@/lib/queries';

const onError = (e: Error) => Alert.alert('Something went wrong', e.message);

// ---------- Ratings ----------

const STARS = [1, 2, 3, 4, 5] as const;

/** Five stars; tapping the current rating again clears it. Read-only without onChange. */
export function Stars({ value, onChange, size = 26 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: onChange ? 6 : 2 }} accessibilityRole={onChange ? 'adjustable' : 'image'} accessibilityLabel={value ? `${value} of 5 stars` : 'Not rated'}>
      {STARS.map((n) => {
        const on = value != null && n <= value;
        const star = <Icon name={on ? 'star' : 'starEmpty'} size={size} color={on ? Colors.accent : Colors.textMuted} />;
        if (!onChange) return <View key={n}>{star}</View>;
        return (
          <Pressable
            key={n}
            hitSlop={4}
            onPress={() => onChange(value === n ? null : n)}
            accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
            style={({ pressed }) => pressed && { transform: [{ scale: 0.85 }] }}>
            {star}
          </Pressable>
        );
      })}
    </View>
  );
}

/** "Your rating" line for a show or movie page. */
export function RatingRow({ kind, id, rating }: { kind: TitleKind; id: number; rating: number | null }) {
  const set = useSetRating();
  return (
    <View style={styles.ratingRow}>
      <T variant="label" style={{ flex: 1 }}>
        Your rating
      </T>
      <Stars value={rating} onChange={(v) => set.mutate({ kind, id, rating: v }, { onError })} />
    </View>
  );
}

// ---------- Favourites ----------

export function FavoriteButton({ kind, id, favorite }: { kind: TitleKind; id: number; favorite: boolean }) {
  const set = useSetFavorite();
  return (
    <Button
      style={{ flex: 1 }}
      kind={favorite ? 'secondary' : 'ghost'}
      icon={favorite ? 'heartFill' : 'heart'}
      title={favorite ? 'Favourite' : 'Add to favourites'}
      onPress={() => set.mutate({ kind, id, favorite: !favorite }, { onError })}
    />
  );
}

// ---------- Episode reactions ----------

export const REACTIONS = [
  { key: 'loved', emoji: '😍', label: 'Loved it' },
  { key: 'funny', emoji: '😂', label: 'Funny' },
  { key: 'shocked', emoji: '😱', label: 'Shocked' },
  { key: 'tense', emoji: '😬', label: 'Tense' },
  { key: 'sad', emoji: '😢', label: 'Sad' },
  { key: 'meh', emoji: '😐', label: 'Meh' },
] as const;

export function reactionOf(key: string | null | undefined) {
  return REACTIONS.find((r) => r.key === key);
}

/** The six reactions as square chips; tapping the chosen one again clears it. */
export function ReactionChips({ value, onPick }: { value: string | null; onPick: (key: string | null) => void }) {
  return (
    <View style={styles.chips}>
      {REACTIONS.map((r) => {
        const on = r.key === value;
        return (
          <Pressable
            key={r.key}
            onPress={() => onPick(on ? null : r.key)}
            accessibilityRole="button"
            accessibilityLabel={r.label}
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { transform: [{ scale: 0.9 }] }]}>
            <Text style={styles.emoji}>{r.emoji}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Reaction chips for one watched episode, saved as soon as one is tapped. */
export function EpisodeReactions({ episodeId, value }: { episodeId: number; value: string | null }) {
  const set = useSetReaction();
  return <ReactionChips value={value} onPick={(reaction) => set.mutate({ episodeId, reaction }, { onError })} />;
}

// The prompt shown after an episode is ticked. One at a time: ticking another episode replaces it.

type Ask = { episodeId: number; title: string; at: number };
let ask: Ask | null = null;
const listeners = new Set<() => void>();
const setAsk = (next: Ask | null) => {
  ask = next;
  listeners.forEach((l) => l());
};

/** Offers a quick reaction to an episode that was just marked watched. */
export function askReaction(episodeId: number, title: string) {
  setAsk({ episodeId, title, at: Date.now() });
}

const PROMPT_MS = 8000;

/** Floating "How was it?" bar. Place it last in a screen; `bottom` keeps it clear of the tab bar. */
export function ReactionPrompt({ bottom }: { bottom: number }) {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ask
  );
  const set = useSetReaction();

  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setAsk(null), PROMPT_MS);
    return () => clearTimeout(t);
  }, [current]);

  if (!current) return null;
  return (
    <Animated.View key={current.at} entering={FadeInDown.duration(180)} exiting={FadeOutDown.duration(150)} style={[styles.prompt, { bottom }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <T variant="label" color={Colors.text} style={{ flex: 1 }} numberOfLines={1}>
          How was {current.title}?
        </T>
        <Pressable onPress={() => setAsk(null)} hitSlop={10} accessibilityLabel="Dismiss">
          <Icon name="close" size={18} color={Colors.textMuted} />
        </Pressable>
      </View>
      <ReactionChips
        value={null}
        onPick={(reaction) => {
          setAsk(null);
          if (reaction) set.mutate({ episodeId: current.episodeId, reaction }, { onError });
        }}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xs },
  chips: { flexDirection: 'row', gap: Spacing.sm },
  chip: {
    width: 40,
    height: 40,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { borderColor: Colors.accent, backgroundColor: Colors.accentSoft },
  emoji: { fontSize: 20 },
  prompt: {
    position: 'absolute',
    left: Spacing.lg,
    right: Spacing.lg,
    gap: Spacing.md,
    padding: Spacing.lg,
    backgroundColor: Colors.surfaceRaised,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
});
