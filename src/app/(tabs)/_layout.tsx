import { NativeTabs } from 'expo-router/native-tabs';

import { Colors, Fonts } from '@/constants/theme';

export default function TabLayout() {
  return (
    <NativeTabs
      backgroundColor={Colors.background}
      indicatorColor={Colors.accentSoft}
      iconColor={{ default: Colors.textMuted, selected: Colors.accent }}
      labelStyle={{ default: { color: Colors.textMuted, fontFamily: Fonts.medium }, selected: { color: Colors.accent, fontFamily: Fonts.medium } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Shows</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="tv" md="tv" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="movies">
        <NativeTabs.Trigger.Label>Movies</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="film" md="movie" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="discover">
        <NativeTabs.Trigger.Label>Discover</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="sparkle.magnifyingglass" md="explore" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="person" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
