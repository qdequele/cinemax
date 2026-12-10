/** React Query hooks over cloud.ts. Every key starts with 'cloud' so signing out can drop them all. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert } from 'react-native';

import * as cloud from './cloud';
import { queryClient } from './queries';
import { useSession } from './supabase';

const refresh = () => queryClient.invalidateQueries({ queryKey: ['cloud'] });

export function useMyProfile() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['cloud', 'me', session?.user.id],
    queryFn: cloud.getMyProfile,
    enabled: !!session,
  });
}

export function useUpdateProfile() {
  return useMutation({ mutationFn: cloud.updateMyProfile, onSuccess: refresh });
}

export function usePublicProfile(username: string) {
  return useQuery({
    queryKey: ['cloud', 'profile', username.toLowerCase()],
    queryFn: () => cloud.getPublicProfile(username),
  });
}

export function useMyTitle(kind: cloud.Kind, tmdbId: number, enabled: boolean) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['cloud', 'title', kind, tmdbId],
    queryFn: () => cloud.getMyTitle(kind, tmdbId),
    enabled: !!session && enabled,
  });
}

export function useToggleFavorite() {
  return useMutation({
    mutationFn: ({ kind, tmdbId }: { kind: cloud.Kind; tmdbId: number }) => cloud.toggleFavorite(kind, tmdbId),
    onSuccess: refresh,
  });
}

export function useFriendships() {
  const { session } = useSession();
  return useQuery({ queryKey: ['cloud', 'friends'], queryFn: cloud.getFriendships, enabled: !!session });
}

export function useUserSearch(query: string) {
  return useQuery({
    queryKey: ['cloud', 'users', query.trim().toLowerCase()],
    queryFn: () => cloud.searchUsers(query),
    enabled: query.trim().length >= 2,
    placeholderData: (prev) => prev,
  });
}

export function useFriendAction() {
  return useMutation({
    mutationFn: ({ action, id }: { action: 'add' | 'accept' | 'remove'; id: string }) =>
      action === 'add'
        ? cloud.sendFriendRequest(id)
        : action === 'accept'
          ? cloud.acceptFriendRequest(id)
          : cloud.removeFriendship(id),
    onSuccess: refresh,
  });
}

export function useInbox() {
  const { session } = useSession();
  return useQuery({ queryKey: ['cloud', 'inbox'], queryFn: cloud.getInbox, enabled: !!session });
}

export function useMarkRead() {
  return useMutation({ mutationFn: cloud.markRecommendationRead, onSuccess: refresh });
}

export function useRecommend() {
  return useMutation({
    mutationFn: ({ title, friendIds, message }: { title: cloud.TitleRef; friendIds: string[]; message: string }) =>
      cloud.recommend(title, friendIds, message),
    onSuccess: refresh,
  });
}

export function useSignOut() {
  return useMutation({
    mutationFn: cloud.signOut,
    onSuccess: () => queryClient.removeQueries({ queryKey: ['cloud'] }),
    onError: (e) => Alert.alert('Sign-out failed', (e as Error).message),
  });
}
