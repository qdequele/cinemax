import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking, StyleSheet, Switch, View } from 'react-native';

import { Button, Segmented, T } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatDay } from '@/lib/format';
import {
  REMINDER_TIMES,
  enableEpisodeReminders,
  formatReminderTime,
  getPermissionState,
  getReminderSettings,
  remindersSupported,
  sendTestReminder,
  setReminderSettings,
  useReminderSummary,
  type ReminderDay,
} from '@/lib/notifications';

function isoDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Settings → Notifications: the episode reminder switch and when reminders fire. */
export function ReminderSettings() {
  const [settings, setSettings] = useState(getReminderSettings);
  const summary = useReminderSummary();
  // Read again when coming back from the system Settings app.
  const permission = useQuery({ queryKey: ['notifications', 'permission'], queryFn: getPermissionState, staleTime: 0 });
  const { refetch } = permission;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refetch());
    return () => sub.remove();
  }, [refetch]);

  if (!remindersSupported) return null;

  const update = (patch: Partial<typeof settings>) => {
    setReminderSettings(patch);
    setSettings(getReminderSettings());
  };

  const toggle = async (on: boolean) => {
    if (!on) return update({ enabled: false });
    const ok = await enableEpisodeReminders();
    setSettings(getReminderSettings());
    permission.refetch();
    if (!ok) {
      Alert.alert('Notifications are off', 'Allow notifications for Showframe in Settings to get episode reminders.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings() },
      ]);
    }
  };

  const blocked = settings.enabled && permission.data === 'denied';
  const next = summary.next;

  return (
    <View style={styles.group}>
      <T variant="label">Notifications</T>
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontWeight: '600' }}>New episodes</T>
          <T variant="caption">A reminder when a new episode of a show you follow comes out. Episodes on the same day share one.</T>
        </View>
        <Switch
          value={settings.enabled && !blocked}
          onValueChange={toggle}
          trackColor={{ true: Colors.accent, false: Colors.surfaceRaised }}
          thumbColor={Colors.text}
        />
      </View>

      {blocked ? (
        <>
          <T variant="caption" color={Colors.danger}>
            Notifications are turned off for Showframe in the system settings.
          </T>
          <Button title="Open Settings" kind="secondary" onPress={() => Linking.openSettings()} />
        </>
      ) : null}

      {settings.enabled && !blocked ? (
        <>
          <T variant="caption">The catalogue has air dates but not air times, so pick when to be reminded.</T>
          <Segmented<ReminderDay>
            value={settings.day}
            onChange={(day) => update({ day })}
            options={[
              { key: 'air', label: 'Day it airs' },
              { key: 'after', label: 'Day after' },
            ]}
          />
          <Segmented
            value={settings.time}
            onChange={(time) => update({ time })}
            options={REMINDER_TIMES.map((t) => ({ key: t, label: formatReminderTime(t) }))}
          />
          <T variant="caption" color={Colors.text}>
            {next
              ? `Next: ${next.title}, ${formatDay(isoDate(next.date))} at ${next.date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}. ${summary.count} scheduled.`
              : 'No new episodes coming up for the shows you follow.'}
          </T>
        </>
      ) : null}

      {__DEV__ ? (
        <Button
          title="Test reminder in 5 s (dev)"
          kind="ghost"
          onPress={() =>
            sendTestReminder(5)
              .then((name) => Alert.alert('Scheduled', `A reminder for ${name} arrives in 5 seconds. Lock the device or leave the app to see it.`))
              .catch((e) => Alert.alert('Could not schedule', e instanceof Error ? e.message : String(e)))
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
});
