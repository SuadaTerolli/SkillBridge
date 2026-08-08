/**
 * /auth/admin-setup
 *
 * One-time setup form for users who already have a row in the `admins` table
 * (inserted by hand) but no matching Supabase auth.users entry — so they
 * can't sign in yet.
 *
 * Flow:
 *   1. User enters their admin email + the password they want.
 *   2. Frontend POSTs /api/auth/admin-bootstrap.
 *   3. Backend creates (or password-resets) the Supabase auth user, and
 *      re-keys the admin row's UUID to match.
 *   4. Frontend immediately calls supabase.auth.signInWithPassword with the
 *      same credentials — the SIGNED_IN listener in app/_layout.tsx then
 *      routes the admin straight to /admin.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { prettyAlert } from '@/components/PrettyAlert';
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AuthLayout from '../../components/AuthLayout';
import { apiFetch } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { isValidEmail } from '../../lib/validation';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function AdminSetupScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const showError = (msg: string) => {
    void prettyAlert({
      title: 'Admin setup',
      message: msg,
      kind: 'error',
    });
  };

  const handleSetup = async () => {
    setInfo(null);
    if (!isValidEmail(email)) {
      showError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      showError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      // Step 1 — bootstrap on the backend.
      const result = await apiFetch('/api/auth/admin-bootstrap', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setInfo(result.message ?? 'Admin login is ready. Signing you in…');

      // Step 2 — sign in immediately so the user lands on the admin panel.
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error || !data.session) {
        // Bootstrap succeeded but sign-in still failed — most likely the
        // Supabase URL/anon key in the frontend .env is wrong, or the
        // auth user is in a different Supabase project.
        showError(
          (error?.message ?? 'Sign-in failed after bootstrap.') +
          '\n\nDouble-check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY ' +
          'in the frontend .env file — they must match the Supabase project ' +
          'whose service-role key the backend uses.',
        );
        return;
      }
      // _layout.tsx's SIGNED_IN listener will route to /(tabs).
    } catch (err: any) {
      showError(err?.message ?? 'Admin bootstrap failed.');
    } finally {
      setBusy(false);
    }
  };

  // Use AuthLayout so the photo + card layout matches sign-in / sign-up /
  // forgot-password and the other auth pages. Rolling its own SafeAreaView
  // is what made this page look out of place.
  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <View style={styles.content}>
        <Pressable
          style={({ pressed }) => [styles.backButton, pressed && styles.pressedSmall]}
          onPress={() => router.back()}
        >
          <Ionicons name="chevron-back" size={20} color="#FF0A6C" />
        </Pressable>

        <Text style={styles.title}>Admin first-time setup</Text>
        <Text style={styles.subtitle}>
          Use this once if your row already exists in the admins table but
          you can't sign in yet. After this, sign in normally on the Sign In
          page.
        </Text>

        <View style={styles.field}>
          <Text style={styles.label}>Admin email *</Text>
          <TextInput
            style={styles.input}
            placeholder="violazeneli2005@gmail.com"
            placeholderTextColor="#A0A4B0"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Choose a password *</Text>
          <TextInput
            style={styles.input}
            placeholder="At least 6 characters"
            placeholderTextColor="#A0A4B0"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
          />
        </View>

        {info ? <Text style={styles.info}>{info}</Text> : null}

        <Pressable
          style={({ pressed }) => [
            styles.button,
            pressed && { opacity: 0.9 },
            busy && { opacity: 0.6 },
          ]}
          onPress={handleSetup}
          disabled={busy}
        >
          <Text style={styles.buttonText}>
            {busy ? 'Setting up…' : 'Set password and sign in'}
          </Text>
        </Pressable>

        <Pressable onPress={() => router.replace('/auth/sign-in')}>
          <Text style={styles.alt}>Already set up? Sign in.</Text>
        </Pressable>
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  backButton: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: '#EFEFF4',
    alignItems: 'center', justifyContent: 'center',
    alignSelf: 'flex-start',
    marginBottom: 16,
  },
  content: { width: '100%', gap: 14 },
  title: { fontSize: 24, fontFamily: FONT, color: '#111827' },
  subtitle: { fontSize: 13, fontFamily: FONT, color: '#6B7280', lineHeight: 18 },
  field: { width: '100%' },
  label: { marginBottom: 6, fontSize: 13, fontFamily: FONT, color: '#111827' },
  input: {
    height: 46, borderWidth: 1, borderColor: '#E1E4EA',
    borderRadius: 11, paddingHorizontal: 13,
    fontSize: 14, fontFamily: FONT, color: '#111827',
    backgroundColor: '#FFFFFF',
  },
  button: {
    marginTop: 8, height: 46, borderRadius: 12,
    backgroundColor: PINK, alignItems: 'center', justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontFamily: FONT },
  alt: { marginTop: 14, color: PINK, textAlign: 'center', fontSize: 13, fontFamily: FONT },
  info: { color: '#10B981', fontSize: 13, fontFamily: FONT, textAlign: 'center' },
  pressedSmall: { transform: [{ scale: 0.96 }] },
});
