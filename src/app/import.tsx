import { useQuery } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Button, ProgressBar, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { pendingChanges, useSyncStatus } from '@/lib/history';
import { applyImport, type ImportResult } from '@/lib/import/apply';
import { matchImport, type ImportPlan } from '@/lib/import/match';
import { parseExport, readExportFiles } from '@/lib/import/read';
import { invalidateDb } from '@/lib/queries';
import { getSession } from '@/lib/supabase';

type Step = { label: string; done: number; total: number };
type Phase =
  | { name: 'idle' }
  | { name: 'reading'; step: Step }
  | { name: 'preview'; plan: ImportPlan }
  | { name: 'importing'; plan: ImportPlan; step: Step }
  | { name: 'done'; plan: ImportPlan; result: ImportResult };

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const SOURCE = { tvtime: 'TV Time', trakt: 'Trakt' } as const;
const MAX_LISTED = 30;

/** Lets the next frame paint before heavy work (unzipping, parsing) starts. */
const nextFrame = () => new Promise((r) => setTimeout(r, 50));

/** Brings followed shows, watched episodes and movies over from a TV Time or Trakt export. */
export default function ImportScreen() {
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const busy = phase.name === 'reading' || phase.name === 'importing';

  const choose = async () => {
    const picked = await File.pickFileAsync({
      multipleFiles: true,
      mimeTypes: ['application/zip', 'text/csv', 'text/comma-separated-values', 'application/json'],
    });
    if (picked.canceled) return;
    setPhase({ name: 'reading', step: { label: 'Reading the export', done: 0, total: 0 } });
    try {
      await nextFrame();
      const files = await readExportFiles(picked.result.map((f) => ({ name: f.name, bytes: () => f.bytes() })));
      const data = parseExport(files);
      const plan = await matchImport(data, (label, done, total) => setPhase({ name: 'reading', step: { label, done, total } }));
      setPhase({ name: 'preview', plan });
    } catch (e) {
      setPhase({ name: 'idle' });
      Alert.alert('Could not read this export', e instanceof Error ? e.message : String(e));
    }
  };

  const start = async (plan: ImportPlan) => {
    setPhase({ name: 'importing', plan, step: { label: 'Starting', done: 0, total: 0 } });
    try {
      const result = await applyImport(plan, (label, done, total) => setPhase({ name: 'importing', plan, step: { label, done, total } }));
      setPhase({ name: 'done', plan, result });
    } catch (e) {
      setPhase({ name: 'preview', plan });
      Alert.alert('Import stopped', `${e instanceof Error ? e.message : String(e)}\n\nWhat was added so far stays; importing again skips it.`);
    } finally {
      invalidateDb(); // re-read the library and upload the changes
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Import history', gestureEnabled: !busy, headerBackVisible: !busy }} />
      {phase.name === 'idle' ? <Intro onChoose={choose} /> : null}
      {phase.name === 'reading' || phase.name === 'importing' ? <Working step={phase.step} /> : null}
      {phase.name === 'preview' ? <Preview plan={phase.plan} onImport={() => start(phase.plan)} onChoose={choose} /> : null}
      {phase.name === 'done' ? <Done plan={phase.plan} result={phase.result} /> : null}
    </ScrollView>
  );
}

function Intro({ onChoose }: { onChoose: () => void }) {
  return (
    <>
      <View style={styles.group}>
        <T variant="section">Bring your history</T>
        <T>
          Moving from TV Time or Trakt? Import the shows you follow, every episode you watched and your movies, with the dates
          you watched them.
        </T>
      </View>
      <View style={styles.group}>
        <T variant="label">TV Time</T>
        <T variant="caption">The zip TV Time sends when you request a copy of your data. Pick the zip, or the CSV files inside it.</T>
      </View>
      <View style={styles.group}>
        <T variant="label">Trakt</T>
        <T variant="caption">The zip from Trakt&apos;s data export, or the JSON files of your history, watched list and watchlist.</T>
      </View>
      <Button title="Choose export" icon="plus" onPress={onChoose} />
      <T variant="caption">
        Nothing is replaced: what you already track here stays as it is. You see what was found before anything is added.
      </T>
    </>
  );
}

function Working({ step }: { step: Step }) {
  return (
    <View style={styles.working}>
      <ActivityIndicator color={Colors.accent} />
      <T>
        {step.label}
        {step.total > 0 ? ` · ${step.done.toLocaleString()} of ${step.total.toLocaleString()}` : '…'}
      </T>
      {step.total > 0 ? <ProgressBar value={step.done / step.total} style={{ alignSelf: 'stretch' }} /> : null}
      <T variant="caption">Keep Showframe open until this finishes.</T>
    </View>
  );
}

function Counts({ items }: { items: [string, number][] }) {
  return (
    <View style={styles.counts}>
      {items.map(([label, value]) => (
        <View key={label} style={styles.count}>
          <T variant="title">{value.toLocaleString()}</T>
          <T variant="caption">{label}</T>
        </View>
      ))}
    </View>
  );
}

function List({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  const more = names.length - MAX_LISTED;
  return (
    <View style={styles.group}>
      <T variant="label">{title}</T>
      {names.slice(0, MAX_LISTED).map((name, i) => (
        <T key={`${name}-${i}`} variant="caption" color={Colors.text}>
          {name}
        </T>
      ))}
      {more > 0 ? <T variant="caption">and {n(more, 'other')}</T> : null}
    </View>
  );
}

function Preview({ plan, onImport, onChoose }: { plan: ImportPlan; onImport: () => void; onChoose: () => void }) {
  const unmatchedShowEpisodes = plan.unmatchedShows.reduce((sum, s) => sum + s.episodes, 0);
  const skipped = plan.unmatchedShows.length + plan.unmatchedMovies.length;
  const nothing = plan.shows.length + plan.episodes.length + plan.movies.length === 0;
  return (
    <>
      <View style={styles.group}>
        <T variant="section">{SOURCE[plan.source]} export</T>
        <T variant="caption">
          Found {n(plan.found.shows, 'show')}, {n(plan.found.episodes, 'watched episode')} and {n(plan.found.movies, 'movie')}.
        </T>
      </View>
      <View style={styles.group}>
        <T variant="label">Ready to import</T>
        <Counts items={[['shows', plan.shows.length], ['episodes', plan.episodes.length], ['movies', plan.movies.length]]} />
      </View>
      {skipped > 0 || plan.unmatchedEpisodes > 0 ? (
        <View style={styles.group}>
          <T variant="label">Not found in the catalogue</T>
          <T variant="caption">
            {[
              plan.unmatchedShows.length ? `${n(plan.unmatchedShows.length, 'show')} (${n(unmatchedShowEpisodes, 'episode')})` : null,
              plan.unmatchedMovies.length ? n(plan.unmatchedMovies.length, 'movie') : null,
              plan.unmatchedEpisodes ? `${n(plan.unmatchedEpisodes, 'episode')} of shows that were found` : null,
            ]
              .filter(Boolean)
              .join(', ')}{' '}
            will be left out. You can add them by hand later.
          </T>
        </View>
      ) : null}
      <List
        title="Shows left out"
        names={plan.unmatchedShows.map((s) => `${s.name}${s.year ? ` (${s.year})` : ''}${s.episodes ? ` · ${n(s.episodes, 'episode')}` : ''}`)}
      />
      <List title="Movies left out" names={plan.unmatchedMovies.map((m) => `${m.name}${m.year ? ` (${m.year})` : ''}`)} />
      <List title="Notes" names={plan.notes} />
      <Button title="Import" icon="check" onPress={onImport} disabled={nothing} />
      <Button title="Choose another file" kind="ghost" onPress={onChoose} />
    </>
  );
}

function Done({ plan, result }: { plan: ImportPlan; result: ImportResult }) {
  const status = useSyncStatus();
  const signedIn = !!getSession();
  const pending = useQuery({
    queryKey: ['db', 'pending', 'import', status.lastSyncedAt, status.running],
    queryFn: pendingChanges,
    refetchInterval: 2000,
  });
  return (
    <>
      <View style={styles.group}>
        <T variant="section">Imported from {SOURCE[plan.source]}</T>
        <Counts items={[['shows', result.showsAdded], ['episodes', result.episodesAdded], ['movies', result.moviesAdded]]} />
        {result.alreadyThere > 0 ? <T variant="caption">{n(result.alreadyThere, 'item')} you already had here were kept as they were.</T> : null}
        {result.failedShows.length > 0 ? (
          <T variant="caption" color={Colors.danger}>
            Could not load {result.failedShows.join(', ')} from the catalogue: their episodes were left out. Importing again retries them.
          </T>
        ) : null}
      </View>
      {signedIn ? (
        <View style={styles.group}>
          <T variant="label">Backup</T>
          <T variant="caption" color={Colors.text}>
            {status.running
              ? 'Uploading to your account…'
              : pending.data
                ? `${n(pending.data, 'change')} waiting to upload.`
                : 'Everything is saved to your account.'}
          </T>
          {status.error && !status.running ? (
            <T variant="caption" color={Colors.danger}>
              Last sync failed: {status.error}
            </T>
          ) : null}
        </View>
      ) : null}
      <Button title="Done" onPress={() => router.back()} />
    </>
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.lg, gap: Spacing.xl },
  group: { gap: Spacing.sm },
  working: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xxl },
  counts: { flexDirection: 'row', gap: Spacing.sm },
  count: { flex: 1, padding: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surface, gap: Spacing.xs },
});
