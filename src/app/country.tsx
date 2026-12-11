import { Stack, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrorState, Field, HeaderClose, Icon, Loading, T } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import {
  countryName,
  getChosenCountry,
  phoneRegion,
  setChosenCountry,
  useWatchCountries,
  useWatchCountry,
} from '@/lib/watch-providers';

/** The country "Where to watch" shows services for: the phone's region, or one picked here. */
export default function CountryScreen() {
  const insets = useSafeAreaInsets();
  const countries = useWatchCountries();
  const current = useWatchCountry();
  const [query, setQuery] = useState('');
  const followsPhone = getChosenCountry() === null;
  const phone = phoneRegion();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = countries.data ?? [];
    return q ? list.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q) : list;
  }, [countries.data, query]);

  const pick = (code: string | null) => {
    setChosenCountry(code);
    router.back();
  };

  return (
    <>
      <Stack.Screen options={{ headerRight: () => <HeaderClose /> }} />
      {!countries.data ? (
        countries.error ? (
          <ErrorState error={countries.error} />
        ) : (
          <Loading />
        )
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => c.code}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.xl }}
          ListHeaderComponent={
            <View style={styles.header}>
              <T variant="caption" style={styles.inset}>
                The streaming, rental and purchase services shown on title pages are the ones in this country.
              </T>
              <Option
                label={`Follow my phone (${countryName(phone, countries.data)})`}
                hint="Your iPhone’s region, in Settings → General → Language & Region."
                selected={followsPhone}
                onPress={() => pick(null)}
              />
              <Field
                placeholder="Search countries"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                clearButtonMode="while-editing"
                style={styles.inset}
              />
            </View>
          }
          renderItem={({ item }) => (
            <Option label={item.name} selected={!followsPhone && item.code === current} onPress={() => pick(item.code)} />
          )}
        />
      )}
    </>
  );
}

function Option({ label, hint, selected, onPress }: { label: string; hint?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.option} accessibilityRole="button" accessibilityState={{ selected }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: selected ? '600' : '400' }}>{label}</T>
        {hint ? <T variant="caption">{hint}</T> : null}
      </View>
      {selected ? <Icon name="check" size={18} color={Colors.accent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Rows run edge to edge like the country rows below; text and the search field keep the page margin.
  header: { paddingVertical: Spacing.lg, gap: Spacing.md },
  inset: { marginHorizontal: Spacing.lg },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
});
