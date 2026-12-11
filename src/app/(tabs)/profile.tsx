import { router } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { CardRow } from '@/components/card-row';
import { TitleRow } from '@/components/title-row';
import { Icon, ScreenTitle, T, useTabInsets, type IconName } from '@/components/ui';
import { Colors, Fonts, Radius, Spacing } from '@/constants/theme';
import { useCards } from '@/lib/badge-store';
import { splitMinutes } from '@/lib/format';
import { useFavorites, useStats } from '@/lib/queries';
import { useFriendships, useInbox, useMyProfile, useSignOut, useUpdateProfile } from '@/lib/social';
import { supabaseConfigured, useSession } from '@/lib/supabase';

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

      <Cards />

      <Favorites />

      <AccountSection />

      <View style={styles.list}>
        <Row icon="grid" label="Mark what you’ve already seen" onPress={() => router.push('/bulk-seen')} />
        <Row icon="key" label="Settings" onPress={() => router.push('/settings')} />
      </View>

      <T variant="caption" color={Colors.textMuted} style={styles.credit}>
        Show and movie data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
      </T>
    </ScrollView>
  );
}

/** The card collection: the rarest cards earned, or the closest ones to earn. */
function Cards() {
  const { ready, cards, streak } = useCards();
  if (!ready && cards.length === 0) return null;
  const earned = cards.filter((c) => c.earnedAt !== null).length;
  const caption =
    earned === 0
      ? 'Watch, rate and finish lists to collect cards. The closest ones:'
      : streak.current > 1
        ? `On a ${streak.current}-day streak`
        : undefined;
  return (
    <View style={{ marginTop: Spacing.xl }}>
      <CardRow cards={cards} total={cards.length} caption={caption} nudge />
    </View>
  );
}

/** Favourite shows and movies, in the order they were added: the same list as the public profile's. */
function Favorites() {
  const { data } = useFavorites();
  const toRef = (f: NonNullable<typeof data>[number]) => ({
    kind: f.kind === 'show' ? ('tv' as const) : ('movie' as const),
    tmdb_id: f.id,
    name: f.name,
    poster_path: f.poster_path,
    year: f.date && /^\d{4}/.test(f.date) ? Number(f.date.slice(0, 4)) : null,
    rating: f.rating,
  });
  const shows = (data ?? []).filter((f) => f.kind === 'show').map(toRef);
  const movies = (data ?? []).filter((f) => f.kind === 'movie').map(toRef);

  if (!data) return null;
  if (shows.length + movies.length === 0) {
    return (
      <View style={[styles.section, { marginTop: Spacing.xl, gap: Spacing.xs }]}>
        <T variant="section">Favourites</T>
        <T variant="caption">Tap the heart on a show or movie you follow to add it here and to your public profile.</T>
      </View>
    );
  }
  return (
    <View style={{ marginTop: Spacing.xl, gap: Spacing.xl }}>
      <TitleRow title="Favourite shows" items={shows} ranked />
      <TitleRow title="Favourite movies" items={movies} ranked />
    </View>
  );
}

function AccountSection() {
  const { session, loading } = useSession();
  const { data: profile } = useMyProfile();
  const { data: friendships } = useFriendships();
  const { data: inbox } = useInbox();
  const update = useUpdateProfile();
  const signOut = useSignOut();

  if (!supabaseConfigured || loading) return null;

  if (!session) return null; // the root layout shows the sign-in screen instead

  const requests = friendships?.filter((f) => f.incoming).length ?? 0;
  const unread = inbox?.filter((r) => !r.read_at).length ?? 0;
  const username = profile?.username;

  return (
    <View style={styles.list}>
      {username ? (
        <Row icon="person" label={`@${username}`} detail="Public profile" onPress={() => router.push(`/u/${username}`)} />
      ) : (
        <Row icon="person" label="Choose a username" onPress={() => router.push('/profile-edit')} />
      )}
      <Row icon="people" label="Friends" badge={requests} onPress={() => router.push('/friends')} />
      <Row icon="inbox" label="Recommendations" badge={unread} onPress={() => router.push('/inbox')} />
      <Row icon="lock" label="Password" detail="Sign in without a code" onPress={() => router.push('/password')} />
      <View style={styles.rowItem}>
        <Icon name="globe" size={18} color={Colors.textSecondary} />
        <View style={{ flex: 1 }}>
          <T>Public watchlist</T>
          <T variant="caption">Show your watchlist on your profile</T>
        </View>
        <Switch
          value={!!profile?.watchlist_public}
          disabled={!profile || update.isPending}
          onValueChange={(v) => update.mutate({ watchlist_public: v })}
          trackColor={{ true: Colors.accent }}
        />
      </View>
      <Row
        icon="signOut"
        label="Sign out"
        onPress={() =>
          Alert.alert('Sign out?', 'Your shows and movies stay on this phone.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: () => signOut.mutate() },
          ])
        }
      />
    </View>
  );
}

function Row({
  icon,
  label,
  detail,
  badge,
  onPress,
}: {
  icon: IconName;
  label: string;
  detail?: string;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable style={({ pressed }) => [styles.rowItem, pressed && { opacity: 0.7 }]} onPress={onPress}>
      <Icon name={icon} size={18} color={Colors.textSecondary} />
      <T style={{ flex: 1 }} numberOfLines={1}>
        {label}
      </T>
      {detail ? <T variant="caption">{detail}</T> : null}
      {badge ? (
        <View style={styles.badge}>
          <T style={styles.badgeText}>{badge}</T>
        </View>
      ) : null}
      <Icon name="chevronRight" size={14} color={Colors.textMuted} />
    </Pressable>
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
      <T style={{ fontFamily: Fonts.display, fontSize: 48, lineHeight: 52 }}>{value}</T>
      <T variant="caption">{label}</T>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={[styles.card, { flex: 1 }]}>
      <T style={{ fontFamily: Fonts.display, fontSize: 40, lineHeight: 44 }}>{value.toLocaleString()}</T>
      <T variant="caption">{label}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
  row: { flexDirection: 'row', gap: Spacing.md },
  card: { borderWidth: StyleSheet.hairlineWidth, borderColor: Colors.border, borderRadius: Radius.sm, padding: Spacing.lg, gap: Spacing.xs },
  list: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: Radius.sm,
    paddingHorizontal: 6,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: Colors.onAccent, fontWeight: '800', fontSize: 12 },
  credit: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.xl, textAlign: 'center' },
});
