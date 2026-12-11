import { useLocalSearchParams } from 'expo-router';
import { Alert, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InLists } from '@/components/collection-card';
import { DetailHeader } from '@/components/detail-header';
import { RatingRow } from '@/components/marks';
import { SocialActions } from '@/components/social-actions';
import { Button, ErrorState, Loading, T } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatDate, runtime, todayISO, year } from '@/lib/format';
import { useLocalMovie, useMovieDetails, useRemoveMovie, useSaveMovie } from '@/lib/queries';

export default function MovieScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const insets = useSafeAreaInsets();
  const details = useMovieDetails(id);
  const local = useLocalMovie(id);
  const save = useSaveMovie();
  const remove = useRemoveMovie();

  const movie = details.data ?? local.data;
  if (!movie) {
    if (details.error) return <ErrorState error={details.error} />;
    return <Loading />;
  }

  const saved = local.data;
  const watched = !!saved?.watched_at;
  const onWatchlist = !!saved && !watched;
  const released = !movie.release_date || movie.release_date <= todayISO();
  const full = details.data;
  const onError = (e: Error) => Alert.alert('Something went wrong', e.message);

  const meta = [
    year(movie.release_date),
    runtime(movie.runtime),
    full?.genres?.slice(0, 2).map((g) => g.name).join(', ') ?? '',
  ];

  return (
    <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.xxl }}>
      <DetailHeader backdrop={movie.backdrop_path} poster={movie.poster_path} title={movie.title} meta={meta}>
        <View style={{ flexDirection: 'row', gap: Spacing.md }}>
          <Button
            style={{ flex: 1 }}
            kind={onWatchlist ? 'secondary' : 'ghost'}
            icon={onWatchlist ? 'bookmarkFill' : 'bookmark'}
            title={onWatchlist ? 'On watchlist' : 'Watchlist'}
            onPress={() =>
              onWatchlist
                ? remove.mutate(id, { onError })
                : full && save.mutate({ movie: full, watched: false }, { onError })
            }
            disabled={!full && !onWatchlist}
          />
          <Button
            style={{ flex: 1 }}
            kind={watched ? 'secondary' : 'primary'}
            icon={watched ? 'checkCircle' : 'eye'}
            title={watched ? 'Watched' : 'Mark watched'}
            onPress={() => full && save.mutate({ movie: full, watched: !watched }, { onError })}
            disabled={!full || (!released && !watched)}
          />
        </View>
        <SocialActions
          favorite={saved ? !!saved.favorited_at : null}
          title={{
            kind: 'movie',
            tmdb_id: id,
            name: movie.title,
            poster_path: movie.poster_path,
            backdrop_path: movie.backdrop_path,
            year: movie.release_date ? Number(movie.release_date.slice(0, 4)) : null,
          }}
        />
        {watched ? <RatingRow kind="movie" id={id} rating={saved?.rating ?? null} /> : null}
        {watched && saved?.watched_at ? (
          <T variant="caption">Watched on {new Date(saved.watched_at).toLocaleDateString()}</T>
        ) : !released ? (
          <T variant="caption">Releases {formatDate(movie.release_date)}</T>
        ) : null}
        {full?.tagline ? (
          <T style={{ fontStyle: 'italic' }} color={Colors.textSecondary}>
            {full.tagline}
          </T>
        ) : null}
        {movie.overview ? <T color={Colors.textSecondary}>{movie.overview}</T> : null}
      </DetailHeader>
      <InLists kind="movie" id={id} />
    </ScrollView>
  );
}
