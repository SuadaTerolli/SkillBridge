/**
 * /account-created
 *
 * Final destination of the pay-first signup flow. After PayPal confirms the
 * payment AND the backend has created the Supabase auth.users entry + the
 * matching row in businesses / other_users, we land here. The user simply
 * taps "Go to Sign In" and signs in normally.
 *
 * We deliberately do NOT auto-sign-in anymore — the user asked for an
 * explicit success page so they can see "your account is created" before
 * proceeding.
 */

import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AuthLayout from '../components/AuthLayout';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const GREEN = '#16A34A';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

export default function AccountCreatedScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const email = String(params.email || '');
  const userType = String(params.userType || '').toUpperCase();
  const friendlyType =
    userType === 'BUSINESS'
      ? 'business'
      : userType === 'OTHER_USER'
        ? 'professional'
        : userType === 'STUDENT'
          ? 'student'
          : 'user';

  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <View style={styles.page}>
        {/* Pink ring with a green check inside — celebratory but still
            on-brand. */}
        <View style={styles.iconOuter}>
          <View style={styles.iconInner}>
            <Ionicons name="checkmark" size={38} color={GREEN} />
          </View>
        </View>

        <View style={styles.chip}>
          <Ionicons name="sparkles" size={12} color={PINK} />
          <Text style={styles.chipText}>Payment confirmed</Text>
        </View>

        <Text style={styles.title}>Welcome to SkillBridge!</Text>

        <Text style={styles.subtitle}>
          Your {friendlyType} account is set up and ready. Sign in with your
          email and password to start exploring.
        </Text>

        {email ? (
          <View style={styles.emailBox}>
            <Ionicons name="mail-outline" size={14} color={PINK} />
            <Text style={styles.emailText} numberOfLines={1}>
              {email}
            </Text>
          </View>
        ) : null}

        <Pressable
          style={({ pressed }) => [
            styles.button,
            pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
          ]}
          onPress={() =>
            router.replace({
              pathname: '/auth/sign-in',
              params: email ? { email } : {},
            })
          }
        >
          <Ionicons name="log-in-outline" size={18} color="#FFFFFF" />
          <Text style={styles.buttonText}>Sign in to my account</Text>
        </Pressable>

        <Text style={styles.receipt}>
          A receipt for your subscription is in your email inbox.
        </Text>
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  page: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  iconOuter: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  iconInner: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: '#E8F9EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  chipText: {
    color: PINK,
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: '900',
  },
  title: {
    fontSize: isWeb ? 28 : 24,
    fontFamily: FONT,
    color: TEXT_DARK,
    textAlign: 'center',
    fontWeight: '900',
  },
  subtitle: {
    fontSize: 14,
    fontFamily: FONT,
    color: TEXT_MUTED,
    textAlign: 'center',
    maxWidth: 460,
    lineHeight: 21,
  },
  emailBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    maxWidth: '100%',
  },
  emailText: {
    color: TEXT_DARK,
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  button: {
    marginTop: 10,
    width: '100%',
    maxWidth: 420,
    height: 52,
    paddingHorizontal: 28,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FONT,
    fontWeight: '900',
  },
  receipt: {
    marginTop: 6,
    fontSize: 11.5,
    color: '#9CA3AF',
    fontFamily: FONT,
    textAlign: 'center',
  },
});
