import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { imageUrl } from '@/lib/tmdb';
import { countryName, useWatchCountries, useWatchProviders, type WatchService } from '@/lib/watch-providers';

const GROUPS = [
  { key: 'stream', label: 'Stream' },
  { key: 'free', label: 'Free' },
  { key: 'ads', label: 'Free with ads' },
  { key: 'rent', label: 'Rent' },
  { key: 'buy', label: 'Buy' },
] as const;

/**
 * The services a title is on in the chosen country, grouped by how you get it. Tapping a service opens
 * TMDB's "where to watch" page, which links on to each service. The data is JustWatch's, credited below.
 */
export function WhereToWatch({ kind, id }: { kind: 'movie' | 'tv'; id: number }) {
  const providers = useWatchProviders(kind, id);
  const countries = useWatchCountries();
  // Nothing to show while it loads, or when the backend can't be reached: it's an extra, not the page.
  if (!providers.data) return null;

  const data = providers.data;
  const country = countryName(data.country, countries.data);
  const groups = GROUPS.map((g) => ({ ...g, services: data[g.key] })).filter((g) => g.services.length > 0);
  const open = data.link ? () => WebBrowser.openBrowserAsync(data.link!) : undefined;

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <T variant="section" style={{ flex: 1 }}>
          Where to watch
        </T>
        <Pressable onPress={() => router.push('/country')} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Country: ${country}. Change`}>
          <T variant="caption" color={Colors.accent}>
            {country}
          </T>
        </Pressable>
      </View>
      {groups.length === 0 ? (
        <T variant="caption">Nothing to stream, rent or buy in this country yet.</T>
      ) : (
        groups.map((g) => (
          <View key={g.key} style={{ gap: Spacing.sm }}>
            <T variant="label">{g.label}</T>
            <View style={styles.services}>
              {g.services.map((s) => (
                <Service key={s.id} service={s} onPress={open} />
              ))}
            </View>
          </View>
        ))
      )}
      <T variant="caption" color={Colors.textMuted}>
        Availability data from JustWatch.{open && groups.length ? ' Tap a service to see its offers.' : ''}
      </T>
    </View>
  );
}

function Service({ service, onPress }: { service: WatchService; onPress?: () => void }) {
  const uri = imageUrl(service.logo_path, 'w92');
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.service} accessibilityRole="link" accessibilityLabel={service.name}>
      {uri ? <Image source={{ uri }} style={styles.logo} contentFit="cover" transition={150} /> : <View style={styles.logo} />}
      <T variant="caption" numberOfLines={2} style={styles.name}>
        {service.name}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.md },
  services: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  service: { width: 64, alignItems: 'center', gap: Spacing.xs },
  logo: { width: 48, height: 48, borderRadius: Radius.lg, backgroundColor: Colors.surfaceRaised, borderWidth: 1, borderColor: Colors.border },
  name: { textAlign: 'center', fontSize: 11 },
});
