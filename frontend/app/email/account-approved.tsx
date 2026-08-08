/**
 * /email/account-approved — final success screen.
 *
 * Used in two contexts:
 *   1. Business / Other-User: after a successful PayPal payment.
 *   2. Student: after an admin approves their account (reached by clicking
 *      the "Open SkillBridge" button in the approval email).
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View  } from 'react-native';
import AuthLayout from '../../components/AuthLayout';

const isWeb = Platform.OS === 'web';
const DARK = '#101828';
const GRAY = '#667085';
const GREEN = '#16A34A';
const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

export default function AccountApprovedScreen() {
  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <View style={styles.content}>
        {/* Pink gradient-style success icon. We use the green check inside a
            pink ring so the page reads as "approved + on brand". */}
        <View style={styles.iconOuter}>
          <View style={styles.iconInner}>
            <Ionicons name="checkmark" size={36} color={GREEN} />
          </View>
        </View>

        <View style={styles.chip}>
          <Ionicons name="sparkles" size={12} color={PINK} />
          <Text style={styles.chipText}>You're approved</Text>
        </View>

        <Text style={styles.title}>Welcome to SkillBridge</Text>

        <Text style={styles.description}>
          Your account has been approved and is now active. Sign in to set up
          your profile and start exploring opportunities.
        </Text>

        {/* Three quick-tip pills to give the user a sense of what's next
            without forcing them through an onboarding flow. */}
        <View style={styles.tips}>
          <Tip icon="search-outline" text="Search jobs and people" />
          <Tip icon="briefcase-outline" text="Apply with one tap" />
          <Tip icon="star-outline" text="Build your reputation with reviews" />
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.button,
            pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
          ]}
          onPress={() => router.replace('/auth/sign-in')}
        >
          <Ionicons name="log-in-outline" size={18} color="#FFFFFF" />
          <Text style={styles.buttonText}>Sign in to my account</Text>
        </Pressable>
      </View>
    </AuthLayout>
  );
}

function Tip({
  icon,
  text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}) {
  return (
    <View style={styles.tipPill}>
      <Ionicons name={icon} size={14} color={PINK} />
      <Text style={styles.tipText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    alignItems: 'center',
  },
  // Pink ring around the green check — feels celebratory without breaking
  // the pink brand wash on this page.
  iconOuter: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  iconInner: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#E8F9EF',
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
    marginBottom: 10,
  },
  chipText: { color: PINK, fontWeight: '900', fontSize: 11 },
  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: DARK,
    textAlign: 'center',
    marginBottom: 10,
  },
  description: {
    fontSize: isWeb ? 14.5 : 13.5,
    lineHeight: isWeb ? 22 : 20,
    color: GRAY,
    textAlign: 'center',
    marginBottom: 22,
  },
  tips: {
    width: '100%',
    flexDirection: 'column',
    gap: 8,
    marginBottom: 26,
  },
  tipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  tipText: {
    color: DARK,
    fontSize: 13,
    fontWeight: '700',
  },
  button: {
    width: '100%',
    height: 52,
    borderRadius: 14,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
});
