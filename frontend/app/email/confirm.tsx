/**
 * /email/confirm?token=...
 *
 * Landing page the user lands on when they tap the confirmation button
 * inside the signup email. The page silently calls
 * `GET /api/signup/confirm` with the token and routes based on the
 * returned userType:
 *
 *   STUDENT     → /email/account-pending-approval
 *   BUSINESS    → /choose-plan?type=business&token=...
 *   OTHER_USER  → /choose-plan?type=user&token=...
 *
 * The user is NOT signed in yet — there's no Supabase auth.users record
 * either. The token in the URL is what carries identity forward through
 * the payment flow.
 *
 * UI rules (per the user's "no debug pages, no maximised version where
 * nothing is seen" feedback):
 *   • A clean, branded card centered on a pink wash background.
 *   • While the API call is in flight we show a friendly "Confirming…"
 *     state — no scary technical text.
 *   • If the call fails, we DON'T show backend stack traces / hostnames
 *     to the user. We show a short branded copy with a primary "Try
 *     again" button (re-runs the call) and a secondary "Sign in" button
 *     so they always have a way out. We retry the API call once
 *     automatically before showing the failure card.
 *   • The card has a fixed max-width so it never stretches edge-to-edge
 *     on desktop. The whole page reads as a sibling of the rest of the
 *     branded auth screens (sign-in, choose-plan, check-email).
 */

import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AuthLayout from '../../components/AuthLayout';
import { apiFetch } from '../../lib/api';

const isWeb = Platform.OS === 'web';

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

type Phase = 'pending' | 'success' | 'failed';

export default function ConfirmEmailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const token = String(params.token || '');
  const [phase, setPhase] = useState<Phase>('pending');
  const handledRef = useRef(false);
  const attemptRef = useRef(0);

  const runConfirm = async () => {
    if (!token) {
      setPhase('failed');
      return;
    }
    setPhase('pending');
    try {
      const res = await apiFetch('/api/signup/confirm?token=' + encodeURIComponent(token));
      const userType = String(res.userType || '').toUpperCase();
      setPhase('success');
      // Tiny "Confirmed!" beat before the route change so the user
      // sees a positive confirmation and not just a screen-flip.
      setTimeout(() => {
        if (userType === 'STUDENT') {
          router.replace('/email/account-pending-approval');
          return;
        }
        if (userType === 'BUSINESS') {
          router.replace({
            pathname: '/choose-plan',
            params: { type: 'business', token },
          });
          return;
        }
        if (userType === 'OTHER_USER') {
          router.replace({
            pathname: '/choose-plan',
            params: { type: 'user', token },
          });
          return;
        }
        // Unknown userType — fall through to sign-in so the user
        // isn't stranded.
        router.replace('/auth/sign-in');
      }, 700);
    } catch (err: any) {
      attemptRef.current += 1;
      // Retry the call ONCE automatically — most failures here are
      // transient (backend cold start, brief network blip on a phone
      // that just switched towers). The retry is silent so the user
      // never sees a flash of failure UI for a glitch we recovered
      // from.
      if (attemptRef.current < 2) {
        setTimeout(runConfirm, 1200);
        return;
      }
      setPhase('failed');
    }
  };

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;
    runConfirm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Wrap the confirmation card in AuthLayout so this page picks up the
  // exact same split-pane chrome as the welcome / sign-in / check-email
  // screens on web. Previously it rendered as a tiny 440px-wide card
  // floating in the middle of a 1440px pink wash, which the user
  // described as "maximised but blank" when they clicked the email link
  // from their inbox. With AuthLayout it shares the photo-on-the-left,
  // content-on-the-right layout every other email-driven page already
  // uses — one consistent visual family across the whole flow.
  return (
    <AuthLayout contentMaxWidth={440}>
      <View style={styles.cardInner}>
        {phase === 'pending' ? (
            <>
              <View style={styles.iconCircle}>
                <Ionicons name="mail-open-outline" size={36} color={PINK} />
              </View>
              <View style={styles.chip}>
                <Ionicons name="hourglass-outline" size={12} color={PINK} />
                <Text style={styles.chipText}>Almost there</Text>
              </View>
              <Text style={styles.title}>Confirming your email…</Text>
              <Text style={styles.subtitle}>
                One moment — we're verifying your link and getting your account
                ready.
              </Text>
              <ActivityIndicator color={PINK} style={{ marginTop: 4 }} />
            </>
          ) : null}

          {phase === 'success' ? (
            <>
              <View style={[styles.iconCircle, styles.iconCircleSuccess]}>
                <Ionicons name="checkmark-circle" size={42} color={PINK} />
              </View>
              <View style={styles.chip}>
                <Ionicons name="checkmark-outline" size={12} color={PINK} />
                <Text style={styles.chipText}>Email confirmed</Text>
              </View>
              <Text style={styles.title}>You're confirmed!</Text>
              <Text style={styles.subtitle}>
                Taking you to the next step…
              </Text>
            </>
          ) : null}

          {phase === 'failed' ? (
            <>
              <View style={[styles.iconCircle, styles.iconCircleWarning]}>
                <Ionicons name="refresh-outline" size={34} color={PINK} />
              </View>
              <View style={styles.chip}>
                <Ionicons name="alert-circle-outline" size={12} color={PINK} />
                <Text style={styles.chipText}>One quick retry</Text>
              </View>
              <Text style={styles.title}>Let's try that again</Text>
              <Text style={styles.subtitle}>
                We couldn't confirm your email just now. Tap the button below
                and we'll give it another go — it usually works on the second
                try.
              </Text>
              <View style={styles.buttonStack}>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => {
                    attemptRef.current = 0;
                    runConfirm();
                  }}
                >
                  <Ionicons name="refresh" size={16} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>Try again</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.outlineButton,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.replace('/auth/sign-in')}
                >
                  <Text style={styles.outlineButtonText}>Go to sign in</Text>
                </Pressable>
              </View>
            </>
          ) : null}
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  // The outer card chrome (white background, pink border, shadow) is now
  // provided by AuthLayout's `card` style — `cardInner` just centres the
  // status icon / chip / text / buttons inside it. Keeping the icon +
  // chip + title sized the same as before so the page reads identical
  // to the user even though the surrounding layout changed.
  cardInner: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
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
    marginBottom: 6,
  },
  iconCircleSuccess: { backgroundColor: '#FFE4F0' },
  iconCircleWarning: { backgroundColor: PINK_LIGHT },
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
    fontSize: isWeb ? 24 : 20,
    fontWeight: '900',
    color: TEXT_DARK,
    textAlign: 'center',
    marginTop: 4,
  },
  subtitle: {
    fontSize: 13.5,
    color: TEXT_MUTED,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 360,
    fontWeight: '600',
  },
  buttonStack: {
    width: '100%',
    gap: 10,
    marginTop: 12,
  },
  primaryButton: {
    width: '100%',
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: PINK,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  outlineButton: {
    width: '100%',
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PINK,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineButtonText: { color: PINK, fontSize: 14, fontWeight: '900' },
  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
});
