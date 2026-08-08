import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import AuthLayout from '../../components/AuthLayout';
import { apiFetch } from '../../lib/api';

const isWeb = Platform.OS === 'web';

const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const DARK = '#100525';
const GRAY = '#667085';

export default function CheckEmailScreen() {
  const [status, setStatus] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'ok' | 'err' | null>(null);

  const handleResend = async () => {
    setStatus(null);
    try {
      const raw = await AsyncStorage.getItem('pendingRegistration');
      if (!raw) {
        setStatus('Could not find your email. Please go back and try again.');
        setStatusKind('err');
        return;
      }
      const { email } = JSON.parse(raw);
      // Backend owns the pending_signups table — Supabase's resend wouldn't
      // work because there's no auth.users entry yet.
      await apiFetch('/api/signup/resend-email', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setStatus('Confirmation email resent — please check your inbox.');
      setStatusKind('ok');
    } catch (err: any) {
      setStatus(err?.message ?? 'Could not resend email.');
      setStatusKind('err');
    }
  };

  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <Pressable
        style={({ pressed }) => [
          styles.backButton,
          pressed && { opacity: 0.85 },
        ]}
        onPress={() => router.replace('/')}
      >
        <Ionicons name="chevron-back" size={20} color={PINK} />
      </Pressable>

      <View style={styles.content}>
        <View style={styles.iconOuter}>
          <View style={styles.iconInner}>
            <Ionicons name="mail-outline" size={34} color={PINK} />
          </View>
        </View>

        <View style={styles.chip}>
          <Ionicons name="hourglass-outline" size={12} color={PINK} />
          <Text style={styles.chipText}>Email sent</Text>
        </View>

        <Text style={styles.title}>Check your inbox</Text>

        <Text style={styles.description}>
          We've sent you a confirmation link. Tap it to finish setting up
          your account.
        </Text>

        {status ? (
          <View
            style={[
              styles.statusBox,
              statusKind === 'err' && styles.statusBoxError,
            ]}
          >
            <Ionicons
              name={
                statusKind === 'err'
                  ? 'alert-circle-outline'
                  : 'checkmark-circle-outline'
              }
              size={16}
              color={statusKind === 'err' ? '#B91C1C' : PINK}
            />
            <Text
              style={[
                styles.statusText,
                statusKind === 'err' && styles.statusTextError,
              ]}
            >
              {status}
            </Text>
          </View>
        ) : null}

        <Text style={styles.smallText}>Didn&apos;t receive it?</Text>

        <Pressable
          style={({ pressed }) => [
            styles.outlineButton,
            pressed && styles.pressed,
          ]}
          onPress={handleResend}
        >
          <Ionicons name="refresh-outline" size={16} color={PINK} />
          <Text style={styles.outlineButtonText}>Resend link</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.pressed,
          ]}
          onPress={() => router.push('/auth/sign-in')}
        >
          <Text style={styles.primaryButtonText}>Go to sign in</Text>
        </Pressable>
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    alignSelf: 'flex-start',
  },

  content: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
  },

  iconOuter: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  iconInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  chipText: { color: PINK, fontWeight: '900', fontSize: 11 },

  title: {
    fontSize: isWeb ? 26 : 22,
    lineHeight: isWeb ? 32 : 28,
    fontWeight: '900',
    color: DARK,
    textAlign: 'center',
  },

  description: {
    fontSize: 13.5,
    lineHeight: 20,
    color: GRAY,
    textAlign: 'center',
    paddingHorizontal: 4,
    marginBottom: 4,
  },

  statusBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    width: '100%',
  },
  statusBoxError: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  statusText: {
    color: PINK,
    fontSize: 12.5,
    fontWeight: '800',
    flex: 1,
    lineHeight: 18,
  },
  statusTextError: { color: '#B91C1C' },

  smallText: {
    fontSize: 13,
    color: GRAY,
    fontWeight: '700',
    marginTop: 4,
  },

  outlineButton: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PINK,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  outlineButtonText: {
    color: PINK,
    fontSize: 14,
    fontWeight: '900',
  },

  primaryButton: {
    width: '100%',
    height: 50,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },

  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
});
