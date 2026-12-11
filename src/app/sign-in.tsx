import * as AppleAuthentication from 'expo-apple-authentication';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { ProfileForm } from '@/components/profile-form';
import { Button, Field, Loading, Logo, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { sendCode, signInWithApple, signInWithPassword, verifyCode, verifyEmailLink } from '@/lib/cloud';
import { useSession } from '@/lib/supabase';

/**
 * The app's front door: the root layout shows only this screen until you are signed in and have a username.
 * Sign in with Apple (iOS) or a code sent by email (or a password, once set), then pick a username.
 */
export default function SignInScreen() {
  const { session, loading } = useSession();
  if (loading) return <Loading />;
  return session ? <ProfileForm /> : <CodeSignIn />;
}

function CodeSignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [withPassword, setWithPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Sign-in failed', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      const address = email.trim().toLowerCase();
      await sendCode(address);
      setSentTo(address);
      setCode('');
    });

  // The root layout opens the app once the session and username are there (new accounts pick a username
  // first), and syncs the history as soon as the session appears.

  const isLink = /^https?:\/\//i.test(code.trim());
  const verify = () =>
    run(async () => {
      if (isLink) await verifyEmailLink(code.trim());
      else await verifyCode(sentTo!, code.replace(/\D/g, ''));
    });

  const appleSignIn = () =>
    run(async () => {
      await signInWithApple();
    });

  const passwordSignIn = () =>
    run(async () => {
      await signInWithPassword(email.trim().toLowerCase(), password);
    });

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      <Stack.Screen options={{ title: 'Sign in' }} />
      {sentTo ? (
        <View style={styles.group}>
          <T variant="label">Enter the code</T>
          <T variant="caption">
            We emailed {sentTo}. Type the code from the email here. If the email only has a link, don’t open it: copy it and
            paste it here instead.
          </T>
          <Field
            value={code}
            onChangeText={(t) => setCode(/^\s*https?:/i.test(t) ? t.trim() : t.replace(/\D/g, ''))}
            placeholder="Code or link"
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            autoFocus
            numberOfLines={1}
            style={isLink ? undefined : styles.code}
          />
          <Button title="Sign in" loading={busy} disabled={!isLink && code.replace(/\D/g, '').length < 6} onPress={verify} />
          <View style={styles.row}>
            <Button title="Send a new code" kind="ghost" style={{ flex: 1 }} disabled={busy} onPress={send} />
            <Button title="Change email" kind="ghost" style={{ flex: 1 }} disabled={busy} onPress={() => setSentTo(null)} />
          </View>
        </View>
      ) : withPassword ? (
        <View style={styles.group}>
          <T variant="label">Sign in with a password</T>
          <T variant="caption">Works once you have set a password from your profile. New here? Use an emailed code instead.</T>
          <Field
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            autoCapitalize="none"
            returnKeyType="next"
          />
          <Field
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            secureTextEntry
            autoCapitalize="none"
            textContentType="password"
            autoComplete="current-password"
            autoFocus={emailValid}
            onSubmitEditing={passwordSignIn}
            returnKeyType="go"
          />
          <Button title="Sign in" icon="lock" loading={busy} disabled={!emailValid || !password} onPress={passwordSignIn} />
          <Button title="Email me a code instead" kind="ghost" disabled={busy} onPress={() => setWithPassword(false)} />
        </View>
      ) : (
        <View style={styles.group}>
          <Logo size={64} />
          <T variant="largeTitle">Welcome to Showframe</T>
          <T variant="caption">
            Sign in or create an account with Apple or your email. You get a public profile, friends, and recommendations
            from them. Your watch history stays on this phone; only the list of titles and how far you got is shared.
          </T>
          <AppleButton disabled={busy} onPress={appleSignIn} />
          <T variant="label">Your email</T>
          <Field
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoFocus
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <Button title="Email me a code" loading={busy} disabled={!emailValid} onPress={send} />
          <Button title="Sign in with a password" icon="lock" kind="ghost" onPress={() => setWithPassword(true)} />
          <Button
            title="I already have a code"
            kind="ghost"
            disabled={!emailValid}
            onPress={() => setSentTo(email.trim().toLowerCase())}
          />
        </View>
      )}
    </ScrollView>
  );
}

/** Apple's own button (required by Apple's guidelines), shown only where Sign in with Apple works. */
function AppleButton({ onPress, disabled }: { onPress: () => void; disabled: boolean }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AppleAuthentication.isAvailableAsync().then(setAvailable, () => setAvailable(false));
  }, []);
  if (!available) return null;
  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
      cornerRadius={Radius.md}
      style={[styles.apple, disabled && styles.disabled]}
      onPress={() => {
        if (!disabled) onPress();
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.lg, gap: Spacing.xl },
  group: { gap: Spacing.sm },
  row: { flexDirection: 'row', gap: Spacing.md },
  apple: { height: 48, marginVertical: Spacing.sm },
  disabled: { opacity: 0.5 },
  code: { fontSize: 28, letterSpacing: 6, textAlign: 'center', fontVariant: ['tabular-nums'], color: Colors.text },
});
