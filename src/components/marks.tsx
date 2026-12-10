/**
 * What the user thinks of what they watched: star ratings and favourites for shows and movies, and for
 * each watched episode or movie how it went (feelings, where, with whom, favourite character).
 */
import { Image } from 'expo-image';
import { useEffect, useSyncExternalStore } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { Button, Icon, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import type { TitleKind } from '@/lib/db';
import { useSetFavorite, useSetRating, useSetWatchDetails } from '@/lib/queries';
import { imageUrl, type CastMember } from '@/lib/tmdb';
import { COMPANIONS, FEELINGS, feelingOf, feelingsOf, platformsFor, toggleFeeling, type WatchDetails } from '@/lib/watch-details';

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

// ---------- How a watch went ----------

type WatchKind = 'episode' | 'movie';
type Option = { key: string; label: string; emoji?: string };

/** The emojis of the feelings stored in a reaction, for a compact line such as an episode row. */
export function feelingEmojis(reaction: string | null | undefined) {
  return feelingsOf(reaction)
    .map((k) => feelingOf(k)!.emoji)
    .join('');
}

/** A row of choices: square emoji chips when the options have emojis, pills otherwise. */
function Choices({ options, selected, onPick }: { options: readonly Option[]; selected: (key: string) => boolean; onPick: (key: string) => void }) {
  return (
    <View style={styles.chips}>
      {options.map((o) => {
        const on = selected(o.key);
        return (
          <Pressable
            key={o.key}
            onPress={() => onPick(o.key)}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [o.emoji ? styles.chip : styles.pill, on && styles.chipOn, pressed && { transform: [{ scale: 0.92 }] }]}>
            {o.emoji ? (
              <Text style={styles.emoji}>{o.emoji}</Text>
            ) : (
              <T variant="caption" color={on ? Colors.text : Colors.textSecondary} style={{ fontWeight: '600' }}>
                {o.label}
              </T>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The favourite character: the title's main cast, side by side. Tapping the chosen one again clears it. */
function CharacterChoices({ cast, value, onPick }: { cast: CastMember[]; value: string | null; onPick: (character: string | null) => void }) {
  // A favourite picked before the catalogue's cast changed stays visible.
  const people = value && !cast.some((c) => c.character === value) ? [{ id: -1, name: '', character: value, profile_path: null }, ...cast] : cast;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm }}>
      {people.map((c) => {
        const on = c.character === value;
        return (
          <Pressable
            key={`${c.id}-${c.character}`}
            onPress={() => onPick(on ? null : c.character)}
            accessibilityRole="button"
            accessibilityLabel={c.name ? `${c.character}, played by ${c.name}` : c.character}
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [styles.person, on && styles.chipOn, pressed && { transform: [{ scale: 0.95 }] }]}>
            {c.profile_path ? (
              <Image source={{ uri: imageUrl(c.profile_path, 'w185')! }} style={styles.face} contentFit="cover" />
            ) : (
              <View style={[styles.face, styles.noFace]}>
                <Icon name="person" size={22} color={Colors.textMuted} />
              </View>
            )}
            <T variant="caption" color={Colors.text} numberOfLines={2} style={{ textAlign: 'center', fontWeight: '600' }}>
              {c.character}
            </T>
            {c.name ? (
              <T variant="caption" color={Colors.textMuted} numberOfLines={1} style={{ textAlign: 'center', fontSize: 11 }}>
                {c.name}
              </T>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function Question({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: Spacing.sm }}>
      <T variant="label">{label}</T>
      {children}
    </View>
  );
}

/**
 * Every question about a watched episode or movie, saved as soon as an answer is tapped.
 * The favourite character is asked only when the catalogue has the title's cast.
 */
export function WatchDetailsForm({ kind, id, details, cast }: { kind: WatchKind; id: number; details: WatchDetails; cast: CastMember[] }) {
  const set = useSetWatchDetails();
  const save = (patch: Partial<WatchDetails>) => set.mutate({ kind, id, patch }, { onError });
  const single = (field: 'platform' | 'company') => (key: string) => save({ [field]: details[field] === key ? null : key });
  return (
    <View style={{ gap: Spacing.md }}>
      <Question label="How was it?">
        <Choices
          options={FEELINGS}
          selected={(k) => feelingsOf(details.reaction).includes(k)}
          onPick={(k) => save({ reaction: toggleFeeling(details.reaction, k) })}
        />
      </Question>
      <Question label="Where did you watch it?">
        <Choices options={platformsFor(kind)} selected={(k) => details.platform === k} onPick={single('platform')} />
      </Question>
      <Question label="Who with?">
        <Choices options={COMPANIONS} selected={(k) => details.company === k} onPick={single('company')} />
      </Question>
      {cast.length > 0 || details.favorite_character ? (
        <Question label="Favourite character">
          <CharacterChoices cast={cast} value={details.favorite_character} onPick={(favorite_character) => save({ favorite_character })} />
        </Question>
      ) : null}
    </View>
  );
}

// The prompt shown after an episode or a movie is marked watched: two quick questions, how it felt and
// where it was watched; the rest is on its page. One at a time: a new watch replaces it.

type Ask = { kind: WatchKind; id: number; title: string; at: number; step: 0 | 1 };
let ask: Ask | null = null;
const listeners = new Set<() => void>();
const setAsk = (next: Ask | null) => {
  ask = next;
  listeners.forEach((l) => l());
};

/** Asks how an episode or movie that was just marked watched went. */
export function askAboutWatch(kind: WatchKind, id: number, title: string) {
  setAsk({ kind, id, title, at: Date.now(), step: 0 });
}

const PROMPT_MS = 8000;

/** Floating two-question bar. Place it last in a screen; `bottom` keeps it clear of the tab bar. */
export function WatchPrompt({ bottom }: { bottom: number }) {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ask
  );
  const set = useSetWatchDetails();

  // Each question gets its own few seconds.
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setAsk(null), PROMPT_MS);
    return () => clearTimeout(t);
  }, [current]);

  if (!current) return null;
  const save = (patch: Partial<WatchDetails>) => set.mutate({ kind: current.kind, id: current.id, patch }, { onError });
  const next = () => setAsk(current.step === 0 ? { ...current, step: 1 } : null);
  const first = current.step === 0;
  return (
    <Animated.View key={current.at} entering={FadeInDown.duration(180)} exiting={FadeOutDown.duration(150)} style={[styles.prompt, { bottom }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <T variant="label" color={Colors.text} style={{ flex: 1 }} numberOfLines={1}>
          {first ? `How was ${current.title}?` : 'Where did you watch it?'}
        </T>
        <T variant="caption" color={Colors.textMuted}>
          {current.step + 1}/2
        </T>
        <Pressable onPress={next} hitSlop={10} accessibilityLabel={first ? 'Skip' : 'Dismiss'}>
          <Icon name="close" size={18} color={Colors.textMuted} />
        </Pressable>
      </View>
      <Choices
        options={first ? FEELINGS : platformsFor(current.kind)}
        selected={() => false}
        onPick={(key) => {
          save(first ? { reaction: key } : { platform: key });
          next();
        }}
      />
      {first ? null : (
        <T variant="caption" color={Colors.textMuted}>
          Who you watched it with and your favourite character are on {current.kind === 'movie' ? 'this page' : 'the episode, on the show page'}.
        </T>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  pill: {
    height: 34,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  person: { width: 84, alignItems: 'center', gap: 4, padding: Spacing.xs, borderRadius: Radius.md, borderWidth: 1, borderColor: 'transparent' },
  face: { width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.surfaceRaised },
  noFace: { alignItems: 'center', justifyContent: 'center' },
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
