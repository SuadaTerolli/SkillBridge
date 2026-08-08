import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import AuthLayout from '../../components/AuthLayout';

const isWeb = Platform.OS === 'web';

const DARK = '#101828';
const GRAY = '#667085';
const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

/**
 * /email/account-pending-approval
 *
 * Reached after a student confirms their email. The pending_signups row
 * stays in PENDING until an admin reviews the student card photo and
 * either approves (account becomes active, sends sendAccountApproved
 * email with a "Open SkillBridge" button → /email/account-approved) or
 * rejects (sends sendAccountRejected → /email/account-not-approved).
 */
export default function AccountPendingApprovalScreen() {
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
        <Ionicons name="chevron-back" size={22} color={PINK} />
      </Pressable>

      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Ionicons name="time-outline" size={42} color={PINK} />
        </View>

        <View style={styles.chip}>
          <Ionicons name="hourglass-outline" size={12} color={PINK} />
          <Text style={styles.chipText}>Awaiting review</Text>
        </View>

        <Text style={styles.title}>You're almost in</Text>

        <Text style={styles.description}>
          Thanks for confirming your email! Our team is reviewing your student
          card now. As soon as you're approved we'll email you a link to sign
          in — usually within a day.
        </Text>

        {/* Step strip — gives a sense of progress so the wait doesn't feel
            like a dead end. The current step is the highlighted one. */}
        <View style={styles.stepRow}>
          <Step
            done
            number="1"
            label="Sign up"
          />
          <View style={styles.stepLine} />
          <Step
            done
            number="2"
            label="Email confirmed"
          />
          <View style={[styles.stepLine, styles.stepLineActive]} />
          <Step
            active
            number="3"
            label="Admin review"
          />
          <View style={styles.stepLine} />
          <Step
            number="4"
            label="Welcome"
          />
        </View>

        <View style={styles.infoBox}>
          <Ionicons name="mail-outline" size={18} color={PINK} />
          <Text style={styles.infoText}>
            We'll email you the moment an admin approves your account. Click
            the button in that email to sign in.
          </Text>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.signInButton,
            pressed && { opacity: 0.85 },
          ]}
          onPress={() => router.replace('/auth/sign-in')}
        >
          <Text style={styles.signInButtonText}>Try Sign In Later</Text>
        </Pressable>
      </View>
    </AuthLayout>
  );
}

function Step({
  number,
  label,
  done,
  active,
}: {
  number: string;
  label: string;
  done?: boolean;
  active?: boolean;
}) {
  return (
    <View style={styles.step}>
      <View
        style={[
          styles.stepBubble,
          done && styles.stepBubbleDone,
          active && styles.stepBubbleActive,
        ]}
      >
        {done ? (
          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
        ) : (
          <Text
            style={[
              styles.stepBubbleText,
              active && styles.stepBubbleTextActive,
            ]}
          >
            {number}
          </Text>
        )}
      </View>
      <Text
        style={[
          styles.stepLabel,
          (done || active) && styles.stepLabelActive,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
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
    paddingHorizontal: 4,
  },

  iconCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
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
    lineHeight: isWeb ? 36 : 28,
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
    paddingHorizontal: 4,
  },

  /* ── Step indicator ── */
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 22,
  },
  step: {
    alignItems: 'center',
    width: 60,
    gap: 6,
  },
  stepBubble: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBubbleDone: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  stepBubbleActive: {
    borderColor: PINK,
    backgroundColor: PINK_LIGHT,
  },
  stepBubbleText: { fontSize: 11, fontWeight: '900', color: '#9CA3AF' },
  stepBubbleTextActive: { color: PINK },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: '#E5E7EB',
    marginHorizontal: -2,
  },
  stepLineActive: { backgroundColor: PINK },
  stepLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF',
    textAlign: 'center',
  },
  stepLabelActive: { color: DARK, fontWeight: '900' },

  infoBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 22,
  },

  infoText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: DARK,
    fontWeight: '700',
  },

  signInButton: {
    width: '100%',
    height: 50,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },

  signInButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 14,
  },
});
