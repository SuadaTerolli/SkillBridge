/**
 * /auth/reset-password
 *
 * Landing page when the user clicks the password-reset link from email.
 *
 * Three things can be in the URL when we get here:
 *   1. ?code=…              (PKCE flow, the modern Supabase default)
 *   2. #access_token=…&type=recovery&… (legacy hash fragment)
 *   3. nothing               (link was opened in a different browser)
 *
 * We try each in order, give Supabase up to a couple of seconds to do its
 * own auto-detection, and only show "link not active" once everything's
 * been ruled out.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { prettyAlert } from '@/components/PrettyAlert';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AuthLayout from '../../components/AuthLayout';
import { supabase } from '../../lib/supabase';
import { checkPassword } from '../../lib/validation';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function ResetPasswordScreen() {
  // null = still working it out, true = ready to set new password, false = link is dead
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let resolved = false;

    // Listen for any auth-state change. Supabase fires PASSWORD_RECOVERY
    // (or SIGNED_IN with a recovery token) once it processes the URL; we
    // unblock the UI immediately when that happens.
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session && !resolved) {
        resolved = true;
        setHasSession(true);
      }
    });

    (async () => {
      // 1) Already have a session? Done.
      const existing = await supabase.auth.getSession();
      if (existing.data.session) {
        resolved = true;
        setHasSession(true);
        return;
      }

      // 2) PKCE code in the URL — exchange it explicitly. supabase-js does
      //    this automatically on web (detectSessionInUrl=true), but doing
      //    it ourselves removes any timing race.
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        const code = url.searchParams.get('code');
        // Mobile-UA app handoff. Email clients can't open a
        // skillbridge:// link directly so Supabase recovery emails
        // always land in the browser. Try to open the native app
        // first; if it isn't installed we fall back to the regular
        // web exchange below. Same pattern as /auth/callback — see
        // the comment block there for the full rationale.
        if (code) {
          try {
            const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '';
            const isMobileUA = /iPhone|iPad|iPod|Android/i.test(ua);
            if (isMobileUA) {
              let appOpened = false;
              const onVis = () => {
                if (typeof document !== 'undefined'
                    && document.visibilityState === 'hidden') {
                  appOpened = true;
                }
              };
              if (typeof document !== 'undefined') {
                document.addEventListener('visibilitychange', onVis);
              }
              window.location.href = `skillbridge://auth/reset-password${window.location.search}`;
              await new Promise((r) => setTimeout(r, 1500));
              if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', onVis);
              }
              if (appOpened) {
                // App took over — bail. The native deep-link handler
                // in _layout.tsx will pick up ?code= and route to the
                // reset-password screen inside the app.
                resolved = true;
                return;
              }
            }
          } catch { /* fall through to web exchange */ }
        }
        if (code) {
          try {
            const { data, error } = await supabase.auth.exchangeCodeForSession(code);
            if (!error && data?.session) {
              // Strip the code from the address bar so a refresh can't
              // re-trigger the exchange.
              window.history.replaceState({}, '', window.location.origin + window.location.pathname);
              resolved = true;
              setHasSession(true);
              return;
            }
          } catch {
            // Fall through to the hash-fragment path.
          }
        }

        // 3) Hash-fragment recovery URL — this is what Supabase's
        //    admin/generate_link?type=recovery actually emits after it
        //    verifies the token. The URL ends up as
        //      .../auth/reset-password#access_token=…&refresh_token=…&type=recovery
        //    Our supabase client is configured with flowType='pkce' which
        //    only watches for `?code=`, so we have to seed the session
        //    ourselves with setSession({ access_token, refresh_token }).
        if (window.location.hash && window.location.hash.length > 1) {
          const hash = new URLSearchParams(window.location.hash.slice(1));
          const accessToken = hash.get('access_token');
          const refreshToken = hash.get('refresh_token');
          const type = hash.get('type');
          const errorDescription = hash.get('error_description') || hash.get('error');
          if (errorDescription) {
            // Supabase rejected the link (expired / already used / redirect
            // URL not whitelisted in Supabase project settings, …). Surface
            // the dead-link state so the user can request a fresh one.
            resolved = true;
            setHasSession(false);
            return;
          }
          if (accessToken && refreshToken) {
            try {
              const { data, error } = await supabase.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              });
              if (!error && data?.session) {
                window.history.replaceState({}, '', window.location.origin + window.location.pathname);
                resolved = true;
                setHasSession(true);
                return;
              }
            } catch {
              // Fall through.
            }
          }
          // Some installations only put `type=recovery` + a single token in
          // the hash. Trigger one extra round of getSession() in case
          // supabase-js auto-processed it.
          if (type === 'recovery') {
            const again = await supabase.auth.getSession();
            if (again.data.session) {
              resolved = true;
              setHasSession(true);
              return;
            }
          }
        }
      }

      // 4) Last resort: give supabase-js up to 4 seconds to finish its own
      //    URL processing (some browsers / cold lambdas are slow). If
      //    nothing has shown up by then, the link is genuinely dead.
      setTimeout(async () => {
        if (resolved) return;
        const { data } = await supabase.auth.getSession();
        setHasSession(Boolean(data.session));
      }, 4000);
    })();

    return () => {
      subscription.subscription.unsubscribe();
    };
  }, []);

  const showError = (msg: string) => {
    void prettyAlert({ title: 'Reset password', message: msg, kind: 'error' });
  };

  const handleSubmit = async () => {
    // Mirror the SAME password rules used at sign-up — 8+ chars, one
    // uppercase, one special character, no spaces — so the user can't
    // pick a weak password through the reset flow that they couldn't
    // pick at registration. checkPassword() returns the specific
    // first-failed-rule message instead of a generic "too short".
    const pwErr = checkPassword(password);
    if (pwErr) {
      showError(pwErr);
      return;
    }
    if (password !== confirm) {
      showError('Passwords do not match.');
      return;
    }
    setBusy(true);

    // Supabase's updateUser sometimes throws a transient "Load failed"
    // (network blip / cold lambda / token still propagating). One automatic
    // retry after a short delay clears it almost every time.
    const tryUpdate = async () => {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
    };

    try {
      try {
        await tryUpdate();
      } catch (firstErr: any) {
        await new Promise(r => setTimeout(r, 600));
        await tryUpdate();
      }
      setDone(true);
      // Sign out the recovery session so the user has to sign in fresh
      // with their new password.
      supabase.auth.signOut().catch(() => {});
    } catch (err: any) {
      showError(err?.message ?? 'Could not update your password. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <View style={{ width: '100%' }}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.replace('/auth/sign-in')}
        >
          <Ionicons name="chevron-back" size={24} color="#FF0A6C" />
        </Pressable>

          <View style={styles.content}>
            {hasSession === null ? (
              <>
                <ActivityIndicator color={PINK} />
                <Text style={styles.title}>Opening your reset link…</Text>
                <Text style={styles.subtitle}>
                  Verifying the link from your email. One moment.
                </Text>
              </>
            ) : done ? (
              <>
                <View style={styles.iconCircle}>
                  <Ionicons name="checkmark-circle-outline" size={44} color={PINK} />
                </View>
                <Text style={styles.title}>Password updated</Text>
                <Text style={styles.subtitle}>
                  Your new password is set. Sign in with it now.
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.button, pressed && { opacity: 0.92 }]}
                  onPress={() => router.replace('/auth/sign-in')}
                >
                  <Text style={styles.buttonText}>Go to Sign In</Text>
                </Pressable>
              </>
            ) : hasSession === false ? (
              <>
                <View style={[styles.iconCircle, styles.iconCircleWarn]}>
                  <Ionicons name="alert-circle-outline" size={44} color="#B36B00" />
                </View>
                <Text style={styles.titleCentered}>Reset link not active</Text>
                <Text style={styles.subtitleCentered}>
                  This link has expired or was opened in a different browser.
                  Request a fresh link and try again — make sure to open the
                  email in the same browser you're using now.
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.button, pressed && { opacity: 0.92 }]}
                  onPress={() => router.replace('/auth/forgot-password')}
                >
                  <Text style={styles.buttonText}>Request a new link</Text>
                </Pressable>
                <Pressable onPress={() => router.replace('/auth/sign-in')}>
                  <Text style={styles.alt}>Back to Sign In</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.title}>Choose a new password</Text>
                <Text style={styles.subtitle}>
                  Pick something at least 6 characters long.
                </Text>

                <View style={styles.field}>
                  <Text style={styles.label}>New password *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="8+ chars, 1 uppercase, 1 special character"
                    placeholderTextColor="#A0A4B0"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoCapitalize="none"
                  />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>Confirm new password *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Type it again"
                    placeholderTextColor="#A0A4B0"
                    value={confirm}
                    onChangeText={setConfirm}
                    secureTextEntry
                    autoCapitalize="none"
                  />
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.button,
                    pressed && { opacity: 0.92 },
                    busy && { opacity: 0.6 },
                  ]}
                  onPress={handleSubmit}
                  disabled={busy}
                >
                  <Text style={styles.buttonText}>
                    {busy ? 'Saving…' : 'Update password'}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  backButton: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#EFEFF4',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  content: { width: '100%', gap: 14 },
  iconCircle: {
    alignSelf: 'center',
    width: 70, height: 70, borderRadius: 35,
    backgroundColor: '#FFE4EE',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
  },
  iconCircleWarn: { backgroundColor: '#FFF3DC' },
  title: { fontSize: 24, fontFamily: FONT, color: '#111827' },
  subtitle: { fontSize: 13, fontFamily: FONT, color: '#6B7280', lineHeight: 19 },
  titleCentered: {
    fontSize: 24, fontFamily: FONT, color: '#111827', textAlign: 'center',
  },
  subtitleCentered: {
    fontSize: 13, fontFamily: FONT, color: '#6B7280', lineHeight: 19,
    textAlign: 'center', paddingHorizontal: 8,
  },
  field: { width: '100%' },
  label: { marginBottom: 6, fontSize: 13, fontFamily: FONT, color: '#111827' },
  input: {
    height: 46, borderWidth: 1, borderColor: '#E1E4EA',
    borderRadius: 11, paddingHorizontal: 13,
    fontSize: 14, fontFamily: FONT, color: '#111827',
    backgroundColor: '#FFFFFF',
  },
  button: {
    marginTop: 4, height: 46, borderRadius: 12,
    backgroundColor: PINK, alignItems: 'center', justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontFamily: FONT },
  alt: { marginTop: 8, color: PINK, textAlign: 'center', fontSize: 13, fontFamily: FONT },
  pressedSmall: { transform: [{ scale: 0.96 }] },
});
