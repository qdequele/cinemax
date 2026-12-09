import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, ScreenTitle, T, useTabInsets } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { splitMinutes } from '@/lib/format';
import { useStats } from '@/lib/queries';

export default function ProfileScreen() {
  const insets = useTabInsets();
  const { data: stats } = useStats();

  const tv = splitMinutes(stats?.episodeMinutes ?? 0);
  const movies = splitMinutes(stats?.movieMinutes ?? 0);

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <ScreenTitle
        title="Profile"
        right={
          <Pressable onPress={() => router.push('/settings')} hitSlop={10} accessibilityLabel="Settings">
            <Icon name="more" size={24} color={Colors.textSecondary} />
          </Pressable>
        }
      />

      <View style={styles.section}>
        <TimeCard icon="tv" title="Time on shows" parts={tv} />
        <View style={styles.row}>
          <Stat value={stats?.episodesWatched ?? 0} label="Episodes watched" />
          <Stat value={stats?.showsFollowed ?? 0} label="Shows followed" />
        </View>

        <TimeCard icon="film" title="Time on movies" parts={movies} />
        <View style={styles.row}>
          <Stat value={stats?.moviesWatched ?? 0} label="Movies watched" />
          <Stat value={stats?.watchlist ?? 0} label="On watchlist" />
        </View>
      </View>

      <Pressable style={({ pressed }) => [styles.settingsRow, pressed && { opacity: 0.7 }]} onPress={() => router.push('/settings')}>
        <Icon name="key" size={18} color={Colors.textSecondary} />
        <T style={{ flex: 1 }}>Settings</T>
        <Icon name="chevronRight" size={14} color={Colors.textMuted} />
      </Pressable>

      <T variant="caption" color={Colors.textMuted} style={styles.credit}>
        Show and movie data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
      </T>
    </ScrollView>
  );
}

function TimeCard({
  icon,
  title,
  parts,
}: {
  icon: 'tv' | 'film';
  title: string;
  parts: { months: number; days: number; hours: number };
}) {
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <Icon name={icon} size={16} color={Colors.accent} />
        <T variant="label">{title}</T>
      </View>
      <View style={styles.row}>
        <Unit value={parts.months} label="months" />
        <Unit value={parts.days} label="days" />
        <Unit value={parts.hours} label="hours" />
      </View>
    </View>
  );
}

function Unit({ value, label }: { value: number; label: string }) {
  return (
    <View style={{ flex: 1 }}>
      <T style={{ fontSize: 34, lineHeight: 40, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{value}</T>
      <T variant="caption">{label}</T>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={[styles.card, { flex: 1 }]}>
      <T style={{ fontSize: 26, lineHeight: 32, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{value.toLocaleString()}</T>
      <T variant="caption">{label}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
  row: { flexDirection: 'row', gap: Spacing.md },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    margin: Spacing.lg,
    marginTop: Spacing.xl,
    padding: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
  },
  credit: { paddingHorizontal: Spacing.xl, textAlign: 'center' },
});
