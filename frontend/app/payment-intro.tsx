/**
 * /payment-intro
 *
 * First page a Business or Other-User account lands on right after they
 * confirm their email. It just explains "you need a paid subscription to
 * activate your account" and sends them to /choose-plan.
 *
 * Flow this screen lives in:
 *
 *   Sign up form
 *     → email confirmation link
 *     → /payment-intro       ← THIS SCREEN
 *     → /choose-plan
 *     → /payment             (PayPal sandbox card details)
 *     → backend /api/payments/confirm
 *     → DB row created + isActive=true
 *     → /(tabs)              (welcome page)
 */

import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

export default function PaymentIntroScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const type = String(params.type || 'business');
  const token = String(params.token || '');
  const isBusiness = type === 'business';

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.page}>
          <View style={styles.topRow}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => router.replace('/')}
            >
              <Ionicons name="chevron-back" size={20} color={PINK} />
            </Pressable>

            <View style={styles.stepPill}>
              <Ionicons
                name="checkmark-circle-outline"
                size={12}
                color={PINK}
              />
              <Text style={styles.stepPillText}>
                Step 2 · Activate your account
              </Text>
            </View>
          </View>

          <View style={styles.content}>
            <View style={styles.iconCircle}>
              <Ionicons name="card-outline" size={40} color={PINK} />
            </View>

            <Text style={styles.title}>
              Activate your {isBusiness ? 'business' : 'account'}
            </Text>

            <Text style={styles.subtitle}>
              Your email is confirmed. To finish setting up your{' '}
              {isBusiness ? 'business' : 'professional'} account on SkillBridge
              you need a paid subscription.
            </Text>

            {/* Three-step explainer card — softer than three loose rows. */}
            <View style={styles.stepsCard}>
              <Step
                n="1"
                title="Pick a plan"
                text="Monthly or annual — annual saves you ~8%."
              />
              <View style={styles.stepDivider} />
              <Step
                n="2"
                title="Pay securely via PayPal"
                text="Any major card or your PayPal balance works."
              />
              <View style={styles.stepDivider} />
              <Step
                n="3"
                title="You're in"
                text="Your account is created and you can sign in right away."
              />
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.button,
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
              onPress={() =>
                router.push({
                  pathname: '/choose-plan',
                  params: { type, token },
                })
              }
            >
              <Text style={styles.buttonText}>Continue to choose a plan</Text>
              <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
            </Pressable>

            {/* Trust strip — three small pill-style reassurances at the foot
                of the page. */}
            <View style={styles.trustStrip}>
              <Trust icon="lock-closed-outline" text="Encrypted checkout" />
              <Trust icon="shield-checkmark-outline" text="PayPal Buyer Protection" />
              <Trust icon="time-outline" text="Cancel any time" />
            </View>

            <Text style={styles.note}>
              Until payment goes through, no profile is stored in the database —
              you can safely close the tab and come back later.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Step({
  n,
  title,
  text,
}: {
  n: string;
  title: string;
  text: string;
}) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepBubble}>
        <Text style={styles.stepN}>{n}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.stepText}>{text}</Text>
      </View>
    </View>
  );
}

function Trust({
  icon,
  text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}) {
  return (
    <View style={styles.trustPill}>
      <Ionicons name={icon} size={13} color={PINK} />
      <Text style={styles.trustText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scrollContent: { flexGrow: 1, paddingBottom: 60 },
  page: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 24,
    backgroundColor: '#FFF7FB',
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepPill: {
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
  stepPillText: {
    color: PINK,
    fontSize: 11,
    fontWeight: '900',
    fontFamily: FONT,
  },

  content: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
    gap: 14,
    alignItems: 'stretch',
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: isWeb ? 28 : 24,
    fontFamily: FONT,
    color: TEXT_DARK,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    fontFamily: FONT,
    color: TEXT_MUTED,
    lineHeight: 21,
    textAlign: 'center',
  },

  /* ── Steps card ── */
  stepsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginTop: 8,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
  },
  stepDivider: {
    height: 1,
    backgroundColor: '#F1F1F6',
    marginHorizontal: 6,
  },
  stepBubble: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepN: {
    color: '#FFFFFF',
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: '900',
  },
  stepTitle: {
    fontFamily: FONT,
    fontSize: 14,
    color: TEXT_DARK,
    fontWeight: '900',
  },
  stepText: {
    fontFamily: FONT,
    fontSize: 12.5,
    color: TEXT_MUTED,
    lineHeight: 18,
  },

  button: {
    marginTop: 8,
    height: 52,
    borderRadius: 14,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FONT,
    fontWeight: '900',
  },

  /* ── Trust strip ── */
  trustStrip: {
    marginTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  trustPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  trustText: {
    color: TEXT_DARK,
    fontFamily: FONT,
    fontSize: 11.5,
    fontWeight: '800',
  },

  note: {
    fontSize: 12,
    color: '#8A8A9E',
    fontFamily: FONT,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 17,
  },
});
