/**
 * The sheet a long-press on any poster opens: say where a title stands without opening its page.
 * Movies: to watch or seen, with a rating once seen. Shows: to watch, seen up to a season, or seen all.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RatingRow } from '@/components/marks';
import { Icon, Poster, T, type IconName } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { formatDate, todayISO, year } from '@/lib/format';
import {
  useLocalEpisodes,
  useLocalMovie,
  useLocalShow,
  useMovieDetails,
  useRemoveMovie,
  useSetMovieStatus,
  useSetShowProgress,
  useTvDetails,
  useUnfollowShow,
} from '@/lib/queries';

export type ActionTarget = { kind: 'tv' | 'movie'; tmdb_id: number; name: string; poster_path: string | null };

// One sheet for the whole app, opened from anywhere.
let target: ActionTarget | null = null;
const listeners = new Set<() => void>();
const setTarget = (next: ActionTarget | null) => {
  target = next;
  listeners.forEach((l) => l());
};

/** Opens the sheet for a title. Pass it to a poster's onLongPress. */
export function openTitleActions(t: ActionTarget) {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  setTarget(t);
}

const close = () => setTarget(null);
const onError = (e: Error) => Alert.alert('Something went wrong', e.message);

/** Mount once, at the root of the app. */
export function TitleActionsSheet() {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => target
  );
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={!!current} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close" />
      {current ? (
        <Animated.View
          key={`${current.kind}:${current.tmdb_id}`}
          entering={SlideInDown.duration(220)}
          style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.lg }]}>
          <View style={styles.grabber} />
          {current.kind === 'movie' ? <MovieActions t={current} /> : <ShowActions t={current} />}
        </Animated.View>
      ) : null}
    </Modal>
  );
}

function Header({ t, subtitle }: { t: ActionTarget; subtitle: string }) {
  const open = () => {
    close();
    router.push(t.kind === 'tv' ? `/show/${t.tmdb_id}` : `/movie/${t.tmdb_id}`);
  };
  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.header, pressed && { opacity: 0.7 }]} accessibilityHint="Opens the title's page">
      <Poster path={t.poster_path} width={48} label={t.name} />
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="heading" numberOfLines={2}>
          {t.name}
        </T>
        <T variant="caption">{subtitle}</T>
      </View>
      <Icon name="chevronRight" size={14} color={Colors.textMuted} />
    </Pressable>
  );
}

/** A choice in the sheet; `on` marks the current state. */
function Choice({
  icon,
  label,
  detail,
  on,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  detail?: string;
  on: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: on, disabled }}
      style={({ pressed }) => [styles.choice, on && styles.choiceOn, (pressed || disabled) && { opacity: 0.6 }]}>
      <Icon name={icon} size={18} color={on ? Colors.accent : Colors.text} />
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '600' }} color={on ? Colors.accent : Colors.text}>
          {label}
        </T>
        {detail ? <T variant="caption">{detail}</T> : null}
      </View>
      {on ? <Icon name="check" size={16} color={Colors.accent} /> : null}
    </Pressable>
  );
}

function RemoveLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ alignSelf: 'center', paddingVertical: Spacing.sm }}>
      <T style={{ color: Colors.danger, fontWeight: '600' }}>{label}</T>
    </Pressable>
  );
}

// ---------- Movies ----------

function MovieActions({ t }: { t: ActionTarget }) {
  const local = useLocalMovie(t.tmdb_id);
  const details = useMovieDetails(t.tmdb_id);
  const set = useSetMovieStatus();
  const remove = useRemoveMovie();

  const saved = local.data;
  const seen = !!saved?.watched_at;
  const toWatch = !!saved && !seen;
  const release = saved?.release_date ?? details.data?.release_date ?? null;
  const released = !release || release <= todayISO();
  const busy = set.isPending || remove.isPending || local.isPending;

  return (
    <View style={styles.body}>
      <Header t={t} subtitle={['Movie', year(release)].filter(Boolean).join(' · ')} />
      <View style={styles.choices}>
        <Choice icon="bookmark" label="To watch" on={toWatch} disabled={busy} onPress={() => !toWatch && set.mutate({ id: t.tmdb_id, watched: false }, { onError })} />
        <Choice
          icon="eye"
          label="Seen"
          detail={released || seen ? undefined : `Out ${formatDate(release)}`}
          on={seen}
          disabled={busy || (!released && !seen)}
          onPress={() => !seen && set.mutate({ id: t.tmdb_id, watched: true }, { onError })}
        />
      </View>
      {seen ? <RatingRow kind="movie" id={t.tmdb_id} rating={saved?.rating ?? null} /> : null}
      {set.isPending ? <ActivityIndicator color={Colors.accent} /> : null}
      {saved ? <RemoveLink label="Remove from my movies" onPress={() => remove.mutate(t.tmdb_id, { onSuccess: close, onError })} /> : null}
    </View>
  );
}

// ---------- Shows ----------

/** Where a followed show stands: nothing seen, seen through a season, everything aired seen, or somewhere in between. */
type Progress = { kind: 'none' } | { kind: 'through'; season: number } | { kind: 'all' } | { kind: 'partial'; watched: number; aired: number };

function ShowActions({ t }: { t: ActionTarget }) {
  const local = useLocalShow(t.tmdb_id);
  const episodes = useLocalEpisodes(t.tmdb_id);
  const tv = useTvDetails(t.tmdb_id);
  const set = useSetShowProgress();
  const unfollow = useUnfollowShow();
  const today = todayISO();

  const followed = !!local.data;
  const eps = episodes.data ?? [];

  // Seasons with at least one aired episode: from the saved episodes once followed, else from the catalogue.
  const seasons = followed
    ? [...new Set(eps.filter((e) => e.season > 0 && e.air_date && e.air_date <= today).map((e) => e.season))].sort((a, b) => a - b)
    : (tv.data?.seasons ?? [])
        .filter((s) => s.season_number > 0 && s.air_date && s.air_date <= today)
        .map((s) => s.season_number)
        .sort((a, b) => a - b);

  const progress = ((): Progress | null => {
    if (!followed) return null;
    const aired = eps.filter((e) => e.season > 0 && e.air_date && e.air_date <= today);
    const watched = aired.filter((e) => e.watched_at).length;
    if (watched === 0) return { kind: 'none' };
    if (watched === aired.length) return { kind: 'all' };
    for (const s of seasons) {
      const before = aired.filter((e) => e.season <= s);
      const after = aired.filter((e) => e.season > s);
      if (before.every((e) => e.watched_at) && after.every((e) => !e.watched_at)) return { kind: 'through', season: s };
    }
    return { kind: 'partial', watched, aired: aired.length };
  })();

  const busy = set.isPending || unfollow.isPending || local.isPending || (followed && episodes.isPending);

  const apply = (through: number, label: string) => {
    // Going back unmarks what was watched after that point: say so first.
    const lost = eps.filter((e) => e.season > through && e.watched_at).length;
    const run = () => set.mutate({ id: t.tmdb_id, through }, { onError });
    if (lost === 0) return run();
    Alert.alert(label, `This unmarks ${lost} episode${lost > 1 ? 's' : ''} you marked as watched${through > 0 ? ` after season ${through}` : ''}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', style: 'destructive', onPress: run },
    ]);
  };

  const remove = () =>
    Alert.alert(`Remove ${t.name}?`, 'Your watch history for this show will be deleted.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => unfollow.mutate(t.tmdb_id, { onSuccess: close, onError }) },
    ]);

  // "Seen until" stops before the last season: through the last one is "Seen all".
  const untilSeasons = seasons.slice(0, -1);
  const firstYear = local.data?.first_air_date ?? tv.data?.first_air_date;
  const subtitle = [
    'Series',
    year(firstYear),
    seasons.length ? `${seasons.length} season${seasons.length > 1 ? 's' : ''}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.body}>
      <Header t={t} subtitle={subtitle} />
      {progress?.kind === 'partial' ? (
        <T variant="caption">
          In progress · {progress.watched} of {progress.aired} aired episodes watched
        </T>
      ) : null}
      <View style={styles.choices}>
        <Choice icon="bookmark" label="To watch" on={progress?.kind === 'none'} disabled={busy} onPress={() => progress?.kind !== 'none' && apply(0, 'To watch')} />
        {untilSeasons.length > 0 ? (
          <View style={[styles.choice, progress?.kind === 'through' && styles.choiceOn, { flexDirection: 'column', alignItems: 'stretch' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
              <Icon name="eye" size={18} color={progress?.kind === 'through' ? Colors.accent : Colors.text} />
              <T style={{ fontWeight: '600', flex: 1 }} color={progress?.kind === 'through' ? Colors.accent : Colors.text}>
                Seen until season…
              </T>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm }}>
              {untilSeasons.map((s) => {
                const on = progress?.kind === 'through' && progress.season === s;
                return (
                  <Pressable
                    key={s}
                    disabled={busy}
                    onPress={() => !on && apply(s, `Seen until season ${s}`)}
                    accessibilityRole="radio"
                    accessibilityLabel={`Seen until season ${s}`}
                    accessibilityState={{ checked: on }}
                    style={({ pressed }) => [styles.seasonChip, on && styles.seasonChipOn, (pressed || busy) && { opacity: 0.6 }]}>
                    <T style={{ fontWeight: '700' }} color={on ? Colors.onAccent : Colors.text}>
                      {s}
                    </T>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
        <Choice
          icon="checkCircle"
          label="Seen all"
          detail={seasons.length === 0 && !tv.isPending ? 'Nothing has aired yet' : undefined}
          on={progress?.kind === 'all'}
          disabled={busy || seasons.length === 0}
          onPress={() => progress?.kind !== 'all' && apply(Infinity, 'Seen all')}
        />
      </View>
      {followed && progress && progress.kind !== 'none' ? <RatingRow kind="show" id={t.tmdb_id} rating={local.data?.rating ?? null} /> : null}
      {set.isPending ? <ActivityIndicator color={Colors.accent} /> : null}
      {followed ? <RemoveLink label="Remove from my shows" onPress={remove} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingTop: Spacing.sm,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: Spacing.sm },
  body: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xs },
  choices: { gap: Spacing.sm },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceRaised,
  },
  choiceOn: { borderColor: Colors.accent, backgroundColor: Colors.accentSoft },
  seasonChip: {
    minWidth: 40,
    height: 36,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonChipOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
});
