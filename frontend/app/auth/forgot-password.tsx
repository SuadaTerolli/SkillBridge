/**
 * /auth/forgot-password
 *
 * Calls our backend POST /api/auth/forgot-password instead of Supabase's
 * resetPasswordForEmail. The backend looks up every email-alias variant we
 * may have stored, asks Supabase Admin for a recovery link, and emails the
 * link via OUR SMTP (Spring Mail). This avoids the silent failures users
 * were hitting when Supabase's built-in mailer wasn't configured / rate-
 * limited / blocked unknown domains.
 *
 * The success screen never confirms or denies whether the email exists —
 * that prevents account enumeration. We always say "if an account
 * exists, you'll get a link".
 */

import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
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
import { checkEmail } from '../../lib/validation';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams();
  const initialEmail = typeof params.email === 'string' ? params.email : '';
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const showError = (msg: string) => {
    void prettyAlert({ title: 'Forgot password', message: msg, kind: 'error' });
  };

  const handleSubmit = async () => {
    // Use the same checkEmail() the signup form uses, so the user gets a
    // specific message for each kind of malformed address (missing @,
    // missing domain, double @, stray dot, …) instead of a generic
    // "looks invalid". Trimming is handled inside checkEmail.
    const emailErr = checkEmail(email);
    if (emailErr) {
      showError(emailErr);
      return;
    }
    setBusy(true);
    try {
      const redirectTo =
        Platform.OS === 'web' && typeof window !== 'undefined'
          ? `${window.location.origin}/auth/reset-password`
          : 'skillbridge://auth/reset-password';

      // Backend handles the heavy lifting: alias-variant lookup, Supabase
      // generate_link, send via our SMTP. Always returns 200 — same generic
      // message regardless of whether an account exists.
      await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), redirectTo }),
      });
      setSent(true);
    } catch (err: any) {
      showError(err?.message ?? 'Could not send reset link. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page per the user's "same photo size everywhere" spec.
    <AuthLayout>
      <View style={{ width: '100%' }}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.replace('/auth/sign-in')}
        >
          <Ionicons name="chevron-back" size={24} color="#FF0A6C" />
        </Pressable>

        <View style={styles.content}>
            <Text style={styles.title}>Forgot your password?</Text>

            {!sent ? (
              <>
                <Text style={styles.subtitle}>
                  Enter the email you used to sign up. We'll send you a link to
                  pick a new password.
                </Text>

                <View style={styles.field}>
                  <Text style={styles.label}>Email *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="you@example.com"
                    placeholderTextColor="#A0A4B0"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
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
                    {busy ? 'Sending…' : 'Send reset link'}
                  </Text>
                </Pressable>

                <Pressable onPress={() => router.replace('/auth/sign-in')}>
                  <Text style={styles.alt}>Remembered it? Sign in.</Text>
                </Pressable>
              </>
            ) : (
              <>
                <View style={styles.iconCircle}>
                  <Ionicons name="mail-open-outline" size={40} color={PINK} />
                </View>
                <Text style={styles.subtitle}>
                  If an account exists for{' '}
                  <Text style={{ color: '#111827' }}>{email}</Text>, you'll receive an
                  email with a link to reset your password. Check your inbox (and the
                  spam folder).
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.button, pressed && { opacity: 0.92 }]}
                  onPress={() => router.replace('/auth/sign-in')}
                >
                  <Text style={styles.buttonText}>Back to Sign In</Text>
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
  content: { width: '100%', gap: 16 },
  iconCircle: {
    alignSelf: 'center',
    width: 70, height: 70, borderRadius: 35,
    backgroundColor: '#FFE4EE',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
  },
  title: { fontSize: isWeb ? 30 : 24, fontFamily: FONT, color: '#111827' },
  subtitle: { fontSize: isWeb ? 14 : 13, fontFamily: FONT, color: '#6B7280', lineHeight: 21 },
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
