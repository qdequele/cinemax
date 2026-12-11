/**
 * One card, big: tilt it with a finger, share it as an image (to X or anywhere) or post about it on X.
 * Opened from the collection, a profile, or on its own right after it was earned (`reveal`), when it flips over.
 * With `user`, it is someone else's card, read from their public profile.
 */
import * as Haptics from 'expo-haptics';
import { Stack, router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Linking, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { BadgeCard, CardBack, familyLabel } from '@/components/badge-card';
import { Button, EmptyState, HeaderClose, Loading, ProgressBar, T } from '@/components/ui';
import { Colors, Fonts, Spacing } from '@/constants/theme';
import { cardNumber, progressLabel, RARITIES, shareText, type CardFace } from '@/lib/badges';
import { markCardSeen, useCards } from '@/lib/badge-store';
import { useMyProfile, usePublicProfile } from '@/lib/social';

type Shown = { face: CardFace; earnedAt: number | null; value: number; target: number };

export default function CardScreen() {
  const { id, user, reveal } = useLocalSearchParams<{ id: string; user?: string; reveal?: string }>();
  const mine = useCards();
  const theirs = usePublicProfile(user ?? '');
  const me = useMyProfile();

  let shown: Shown | null = null;
  let loading = false;
  if (user) {
    loading = theirs.isLoading;
    const b = theirs.data?.badges?.find((x) => x.badge_id === id);
    if (b) shown = { face: b.card, earnedAt: Date.parse(b.earned_at), value: 1, target: 1 };
  } else {
    loading = !mine.ready && mine.cards.length === 0;
    const c = mine.cards.find((x) => x.id === id);
    if (c) {
      const { earnedAt, value, target, ...face } = c;
      shown = { face, earnedAt, value, target };
    }
  }
  const owner = user ?? me.data?.username ?? null;

  const unseen = !user && mine.unseen.has(id);
  useEffect(() => {
    if (unseen) markCardSeen(id).catch(() => {});
  }, [unseen, id]);

  if (loading) return <Loading />;
  if (!shown) {
    return (
      <>
        <Stack.Screen options={{ title: '', headerLeft: () => <HeaderClose /> }} />
        <EmptyState icon="badge" title="No such card" message="This card isn’t in the collection." />
      </>
    );
  }
  return <CardView shown={shown} owner={owner} isMine={!user} reveal={reveal === '1'} />;
}

function CardView({ shown, owner, isMine, reveal }: { shown: Shown; owner: string | null; isMine: boolean; reveal: boolean }) {
  const navigation = useNavigation();
  const openCollection = (who: string | null) => leaveForCollection(navigation.getState()?.routes ?? [], who);
  const { face, earnedAt } = shown;
  const locked = earnedAt === null;
  const rarity = RARITIES[face.rarity];
  const insets = useSafeAreaInsets();
  const { width: screen } = useWindowDimensions();
  const width = Math.min(screen - Spacing.xxl * 2, 340);
  const stage = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState<'image' | 'x' | null>(null);

  // Flip in, for a card just earned.
  const flip = useSharedValue(reveal ? 180 : 0);
  const pop = useSharedValue(reveal ? 0.82 : 1);
  useEffect(() => {
    if (!reveal) return;
    flip.value = withDelay(350, withTiming(0, { duration: 750, easing: Easing.out(Easing.cubic) }));
    pop.value = withDelay(350, withSpring(1, { damping: 11, stiffness: 120 }));
    const t = setTimeout(() => {
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 750);
    return () => clearTimeout(t);
  }, [reveal, flip, pop]);

  // Tilt with a finger, springing back on release.
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);
  const clamp = (v: number) => {
    'worklet';
    return Math.max(-14, Math.min(14, v));
  };
  const pan = usePanGesture({
    onUpdate: (e) => {
      'worklet';
      rx.value = clamp(-e.translationY / 9);
      ry.value = clamp(e.translationX / 9);
    },
    onFinalize: () => {
      'worklet';
      rx.value = withSpring(0, { damping: 9 });
      ry.value = withSpring(0, { damping: 9 });
    },
  });

  const front = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { scale: pop.value },
      { rotateX: `${rx.value}deg` },
      { rotateY: `${ry.value + flip.value}deg` },
    ],
  }));
  const back = useAnimatedStyle(() => ({
    transform: [{ perspective: 900 }, { scale: pop.value }, { rotateY: `${flip.value - 180}deg` }],
  }));

  /** The card as a PNG, upright, on the dark stage with its caption. */
  async function capture() {
    rx.value = 0;
    ry.value = 0;
    await new Promise((r) => setTimeout(r, 60));
    return captureRef(stage, { format: 'png', quality: 1, result: 'tmpfile' });
  }

  async function shareImage() {
    setBusy('image');
    try {
      const uri = await capture();
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: face.title });
    } catch (e) {
      Alert.alert('Could not share the card', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function postOnX() {
    setBusy('x');
    try {
      const text = encodeURIComponent(shareText(face, owner));
      await Linking.openURL(`https://x.com/intent/post?text=${text}`);
    } catch (e) {
      Alert.alert('Could not open X', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.xxl }}>
      <Stack.Screen options={{ title: '', headerLeft: () => <HeaderClose /> }} />

      {reveal ? (
        <View style={styles.banner}>
          <T variant="label" color={rarity.color}>
            New card unlocked
          </T>
        </View>
      ) : null}

      <GestureDetector gesture={pan}>
        <View ref={stage} collapsable={false} style={styles.stage}>
          <View style={{ width, height: Math.round(width * 1.4) }}>
            <Animated.View style={[StyleSheet.absoluteFill, styles.face, back, { borderRadius: (14 * width) / 300 }]}>
              <CardBack width={width} />
            </Animated.View>
            <Animated.View
              style={[StyleSheet.absoluteFill, styles.face, front, { shadowColor: rarity.color, borderRadius: (14 * width) / 300 }]}>
              <BadgeCard
                face={face}
                width={width}
                earnedAt={earnedAt}
                owner={owner}
                locked={locked}
                progress={locked ? { value: shown.value / shown.target, label: progressLabel({ ...face, ...shown }) } : undefined}
              />
            </Animated.View>
          </View>
          {!locked && owner ? (
            <T style={styles.caption}>
              {`@${owner}’s collection · `}
              <T style={[styles.caption, { color: Colors.accent }]}>showframe</T>
            </T>
          ) : null}
        </View>
      </GestureDetector>

      <View style={styles.body}>
        <View style={styles.meta}>
          <Meta label="Rarity" value={rarity.label} color={rarity.color} />
          <Meta label="Set" value={familyLabel(face.family)} />
          <Meta label="Number" value={cardNumber(face.number).replace('No. ', '#')} />
        </View>

        {locked ? (
          <View style={{ gap: Spacing.sm }}>
            <T style={{ fontWeight: '700' }}>Locked</T>
            <T color={Colors.textSecondary}>{face.description}</T>
            <ProgressBar value={shown.value / shown.target} style={{ marginTop: Spacing.xs }} />
            <T variant="caption">{progressLabel({ ...face, ...shown })}</T>
          </View>
        ) : (
          <>
            <T color={Colors.textSecondary}>
              {face.description} Earned on{' '}
              {new Date(earnedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.
            </T>
            {isMine ? (
              <View style={{ gap: Spacing.md }}>
                <Button title="Share card" icon="send" loading={busy === 'image'} onPress={shareImage} />
                <Button title="Post on X" kind="ghost" loading={busy === 'x'} onPress={postOnX} />
                <T variant="caption" style={{ textAlign: 'center' }}>
                  “Share card” sends the card as an image: pick X in the list to post it with the picture.
                </T>
              </View>
            ) : (
              <Button title={`See @${owner}’s cards`} kind="secondary" onPress={() => openCollection(owner)} />
            )}
          </>
        )}
        {isMine ? <Button title="Your collection" kind="ghost" icon="grid" onPress={() => openCollection(null)} /> : null}
      </View>
    </ScrollView>
  );
}

/**
 * Closes every card modal on top of the stack first (a reveal can open over another card),
 * so the collection opens as a normal screen rather than as a sheet over a modal.
 */
function leaveForCollection(routes: readonly { name: string }[], user: string | null) {
  let cards = 0;
  for (let i = routes.length - 1; i >= 0 && routes[i].name === 'card/[id]'; i--) cards++;
  if (cards > 0 && router.canDismiss()) router.dismiss(cards);
  setTimeout(() => router.push(user ? { pathname: '/cards', params: { user } } : '/cards'), 350);
}

function Meta({ label, value, color = Colors.text }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T variant="label">{label}</T>
      <T style={{ fontFamily: Fonts.display, fontSize: 22, lineHeight: 26, color }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { alignItems: 'center', paddingTop: Spacing.sm },
  stage: { alignItems: 'center', paddingVertical: Spacing.xl, paddingHorizontal: Spacing.xxl, backgroundColor: Colors.background, gap: Spacing.lg },
  face: { backfaceVisibility: 'hidden', backgroundColor: '#121212', shadowOpacity: 0.45, shadowRadius: 28, shadowOffset: { width: 0, height: 10 } },
  caption: { fontFamily: Fonts.semibold, fontSize: 12, letterSpacing: 1, color: Colors.textSecondary },
  body: { paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  meta: { flexDirection: 'row', gap: Spacing.md, paddingVertical: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: Colors.border },
});
