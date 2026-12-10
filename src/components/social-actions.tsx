import { router } from 'expo-router';
import { View } from 'react-native';

import { FavoriteButton } from '@/components/marks';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { TitleRef } from '@/lib/cloud';
import { useSession } from '@/lib/supabase';

/**
 * Favourite and Recommend buttons for a detail page. Favourites work offline, for titles in the library
 * (`favorite` is null otherwise); Recommend needs an account.
 */
export function SocialActions({ title, favorite }: { title: TitleRef; favorite: boolean | null }) {
  const { session } = useSession();
  if (favorite === null && !session) return null;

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
      {favorite !== null ? (
        <FavoriteButton kind={title.kind === 'tv' ? 'show' : 'movie'} id={title.tmdb_id} favorite={favorite} />
      ) : null}
      {session ? <Button style={{ flex: 1 }} kind="ghost" icon="send" title="Recommend" onPress={recommend} /> : null}
    </View>
  );
}
