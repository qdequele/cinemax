import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { TitleRef } from '@/lib/cloud';
import { useMyTitle, useToggleFavorite } from '@/lib/social';
import { useSession } from '@/lib/supabase';

/** "Best of" and "Recommend" buttons for a detail page. Hidden when signed out. */
export function SocialActions({ title, inLibrary }: { title: TitleRef; inLibrary: boolean }) {
  const { session } = useSession();
  const mine = useMyTitle(title.kind, title.tmdb_id, inLibrary);
  const toggle = useToggleFavorite();
  if (!session) return null;

  const favorite = mine.data?.favorite_rank != null;
  const recommend = () =>
    router.push({
      pathname: '/recommend',
      params: {
        kind: title.kind,
        id: String(title.tmdb_id),
        name: title.name,
        poster: title.poster_path ?? '',
        backdrop: title.backdrop_path ?? '',
        year: title.year ? String(title.year) : '',
      },
    });

  return (
    <View style={{ flexDirection: 'row', gap: Spacing.md }}>
      {inLibrary ? (
        <Button
          style={{ flex: 1 }}
          kind={favorite ? 'secondary' : 'ghost'}
          icon={favorite ? 'heartFill' : 'heart'}
          title={favorite ? `Best of #${mine.data?.favorite_rank}` : 'Best of'}
          loading={toggle.isPending}
          onPress={() =>
            toggle.mutate(
              { kind: title.kind, tmdbId: title.tmdb_id },
              { onError: (e) => Alert.alert('Could not update your best of', e.message) }
            )
          }
        />
      ) : null}
      <Button style={{ flex: 1 }} kind="ghost" icon="send" title="Recommend" onPress={recommend} />
    </View>
  );
}
