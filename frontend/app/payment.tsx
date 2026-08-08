/**
 * /payment?type=...&plan=...&price=...&token=...
 *
 * The PayPal sandbox checkout page in the new pay-first signup flow.
 *
 * Important: at this point the user is NOT signed in to Supabase. There's no
 * auth.users record and no row in businesses/other_users. The pending
 * signup is identified solely by `token` (the random value from the
 * confirmation email).
 *
 * Sequence:
 *   1) Frontend POST /api/signup/paypal/create-order { token, planType }
 *      → backend creates a PayPal order, stashes the orderId on the
 *        pending_signups row, returns { paymentId, approvalUrl }
 *   2) Browser → PayPal sandbox → user pays → PayPal redirects back to
 *      /payment?paypal=success&paymentId=...&token=...&...
 *   3) Frontend POST /api/signup/paypal/confirm { token, paypalPaymentId }
 *      → backend verifies with PayPal, creates auth.users + business/
 *        other_user row, records Subscription + Payment, deletes the
 *        pending_signups row
 *   4) Frontend signs the user in with the email + password we kept in
 *      AsyncStorage (from the registration form) and routes to /(tabs).
 */

import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { apiFetch, getAccessToken, WEB_BASE_URL } from '../lib/api';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';

const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

// Official-looking PayPal blue/yellow used for the secondary "debit /
// credit card" button so the user instantly recognises this as a real
// payment flow. We stay on the pink brand for the primary button.
const PAYPAL_BLUE = '#003087';
const PAYPAL_YELLOW = '#FFC439';

export default function PaymentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const plan = String(params.plan || '');
  const price = String(params.price || '');
  const type = String(params.type || '');
  const tokenParam = String(params.token || '');
  const isBusiness = type === 'business';
  const isAnnual = plan === 'Annual';
  const handledReturnRef = useRef(false);

  const buildPaypalReturnUrl = (kind: 'success' | 'cancel') => {
    if (Platform.OS !== 'web') return `skillbridge://payment/${kind}`;
    if (typeof window === 'undefined')
      return `${WEB_BASE_URL}/payment?paypal=${kind}`;
    return `${window.location.origin}/payment?paypal=${kind}`;
  };

  // Web flow: PayPal redirects back to /payment?paypal=success&paymentId=…
  // Bounce to /payment-processing immediately.
  //
  // Two cases share this screen:
  //   • Fresh signup — `token` is the pending-signup token from the
  //     confirmation email. Processing screen calls the /api/signup/* path.
  //   • Renew / change-plan — the user is already signed in, there's no
  //     signup token, but PayPal still redirects here with paymentId. We
  //     forward `mode=renew` plus the chosen plan so /payment-processing
  //     calls the authenticated /api/payments/* path instead.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;
    if (handledReturnRef.current) return;
    const url = new URL(window.location.href);
    const paypalParam = url.searchParams.get('paypal');
    const paymentId = url.searchParams.get('paymentId');
    const tokenInUrl = url.searchParams.get('token') || tokenParam;
    const modeInUrl = url.searchParams.get('mode') || '';
    const planInUrl = url.searchParams.get('plan') || plan;
    if (paypalParam === 'cancel') {
      setErrorMsg('Payment was cancelled. You can try again any time.');
      window.history.replaceState(
        {},
        '',
        window.location.origin + window.location.pathname,
      );
      return;
    }
    // Defer the redirect to /payment-processing by one microtask. PayPal
    // sandbox redirects the browser straight to `/payment?paypal=success&…`
    // and this useEffect fires before the Expo Router root navigator has
    // finished mounting — calling router.replace synchronously here
    // throws "Attempted to navigate before mounting the Root Layout
    // component" and the user never reaches /payment-processing, so the
    // /api/signup/paypal/confirm call never runs and the account never
    // gets created in the database. setTimeout(0) bumps the navigation
    // to the next microtask, after the root layout has mounted.
    const safeReplace = (target: any) => {
      setTimeout(() => {
        try {
          router.replace(target);
        } catch (e) {
          console.warn('[payment] redirect deferred and still failed:', e);
        }
      }, 0);
    };
    if (paypalParam === 'success' && paymentId) {
      // Renew path — no signup token but `mode=renew` is on the URL.
      if (modeInUrl === 'renew') {
        handledReturnRef.current = true;
        safeReplace({
          pathname: '/payment-processing' as any,
          params: { mode: 'renew', paymentId, type, plan: planInUrl },
        });
        return;
      }
      // Signup path — needs the pending-signup token to confirm.
      if (tokenInUrl) {
        handledReturnRef.current = true;
        safeReplace({
          pathname: '/payment-processing' as any,
          params: { token: tokenInUrl, paymentId, type },
        });
      }
    }
  }, []);

  const payWithPaypal = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const planType = isAnnual ? 'ANNUAL' : 'MONTHLY';

      // The same /payment screen serves two flows. If we have a signup
      // token we're in the pay-first signup path. Otherwise we look for
      // a Supabase access token; if one's there, this is a logged-in
      // user renewing or switching plan, so we hit the authenticated
      // endpoints instead.
      let isRenew = false;
      if (!tokenParam) {
        const authToken = await getAccessToken();
        if (!authToken) {
          throw new Error(
            'Sign in or open the confirmation link from your email to continue.',
          );
        }
        isRenew = true;
      }

      // Build the return URL. For renew we drop `mode=renew` and `plan`
      // on it so the post-PayPal screen can route to the auth confirm
      // path and pass the chosen plan into the body.
      const buildReturnQuery = () => {
        if (isRenew) {
          // Build query string for renew: ?mode=renew&plan=Monthly
          const q = `mode=renew&plan=${encodeURIComponent(plan)}`;
          // For the web flow the buildPaypalReturnUrl already contains
          // `?paypal=success`, so use `&`. For native it's
          // `skillbridge://payment/success` with no query, so use `?`.
          const base = buildPaypalReturnUrl('success');
          return base + (base.includes('?') ? '&' : '?') + q;
        }
        // Signup path — token goes back via the URL.
        return (
          buildPaypalReturnUrl('success') +
          `&token=${encodeURIComponent(tokenParam)}`
        );
      };

      // Pick the right create-order endpoint.
      const createOrderPath = isRenew
        ? '/api/payments/paypal/create-order'
        : '/api/signup/paypal/create-order';
      const createOrderBody = isRenew
        ? {
            userType: isBusiness ? 'BUSINESS' : 'OTHER_USER',
            planType,
            returnUrl: buildReturnQuery(),
            cancelUrl: buildPaypalReturnUrl('cancel'),
          }
        : {
            token: tokenParam,
            planType,
            returnUrl: buildReturnQuery(),
            cancelUrl: buildPaypalReturnUrl('cancel'),
          };

      const order = await apiFetch(createOrderPath, {
        method: 'POST',
        body: JSON.stringify(createOrderBody),
      });

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        setStatusMsg('Connecting to PayPal…');
        window.location.href = order.approvalUrl;
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(
        order.approvalUrl,
        buildPaypalReturnUrl('success'),
      );
      if (result.type !== 'success' || !('url' in result)) {
        setErrorMsg('Payment was cancelled. You can try again any time.');
        return;
      }
      const returnedUrl = (result as any).url as string;
      const qIndex = returnedUrl.indexOf('?');
      const params2 =
        qIndex >= 0
          ? new URLSearchParams(returnedUrl.slice(qIndex + 1))
          : new URLSearchParams();
      const returnedPaymentId =
        params2.get('paymentId') ?? order.paymentId;
      router.replace({
        pathname: '/payment-processing' as any,
        params: isRenew
          ? { mode: 'renew', paymentId: returnedPaymentId, type, plan }
          : { token: tokenParam, paymentId: returnedPaymentId, type },
      });
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Payment failed. Please try again.');
    } finally {
      setBusy(false);
      setStatusMsg(null);
    }
  };

  const payWithMobile = async (platform: 'apple_pay' | 'google_pay') => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (!tokenParam) {
        throw new Error(
          'Missing pending-signup token. Open the confirmation link from your email and continue from there.',
        );
      }
      setStatusMsg('Activating your account…');
      const result = await apiFetch('/api/signup/skip-payment', {
        method: 'POST',
        body: JSON.stringify({
          token: tokenParam,
          planType: isAnnual ? 'ANNUAL' : 'MONTHLY',
          platform,
        }),
      });

      const stored = JSON.parse(
        (await AsyncStorage.getItem('pendingRegistration')) || '{}',
      );
      const email = stored?.email ?? result?.email;
      await AsyncStorage.removeItem('pendingRegistration');

      router.replace({
        pathname: '/account-created',
        params: { email: email ?? '', userType: result?.userType ?? '' },
      });
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Could not finish payment.');
    } finally {
      setBusy(false);
      setStatusMsg(null);
    }
  };

  // Plan recap data shown in the order summary card. Falls back to the
  // sticker prices if the parent route didn't pass the prorated amount.
  const planLabel = `${isBusiness ? 'Business' : 'Other User'} · ${plan || 'Monthly'}`;
  const planSubLabel = isAnnual
    ? 'Billed once per year. Cancel any time.'
    : 'Billed monthly. Cancel any time.';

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
              onPress={() =>
                router.replace({
                  pathname: '/choose-plan',
                  params: { type, token: tokenParam },
                })
              }
            >
              <Ionicons name="chevron-back" size={20} color={PINK} />
            </Pressable>

            <View style={styles.stepPill}>
              <Ionicons name="card-outline" size={12} color={PINK} />
              <Text style={styles.stepPillText}>
                Step 4 · Secure payment
              </Text>
            </View>
          </View>

          <View style={styles.content}>
            <View style={styles.heading}>
              <Text style={styles.title}>Complete your payment</Text>
              <Text style={styles.subtitle}>
                You'll be redirected to PayPal to finish. Your account is only
                created after the payment is confirmed.
              </Text>
            </View>

            {/* ── ORDER SUMMARY CARD ── */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryAccent} pointerEvents="none" />
              <View style={styles.summaryHeader}>
                <View style={styles.summaryIconBox}>
                  <Ionicons name="receipt-outline" size={16} color={PINK} />
                </View>
                <Text style={styles.summaryHeaderText}>Order summary</Text>
              </View>

              <View style={styles.summaryRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryPlanTitle}>{planLabel}</Text>
                  <Text style={styles.summaryPlanSub}>{planSubLabel}</Text>
                </View>
                <Text style={styles.summaryPrice}>{price || '€—'}</Text>
              </View>

              <View style={styles.summaryDivider} />

              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Subtotal</Text>
                <Text style={styles.summaryValue}>{price || '€—'}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Tax</Text>
                <Text style={styles.summaryValue}>Included</Text>
              </View>

              <View style={styles.summaryDivider} />

              <View style={styles.summaryRow}>
                <Text style={styles.totalLabel}>Total due today</Text>
                <Text style={styles.totalValue}>{price || '€—'}</Text>
              </View>
            </View>

            {/* ── PAY BUTTONS ── */}
            {Platform.OS === 'web' ? (
              <View style={styles.payCard}>
                <Text style={styles.payCardTitle}>How would you like to pay?</Text>

                {/* Primary — PayPal-branded yellow button so it reads as a
                    real PayPal CTA the moment the user sees it. */}
                <Pressable
                  style={({ pressed }) => [
                    styles.paypalPrimary,
                    pressed && styles.pressedButton,
                    busy && { opacity: 0.7 },
                  ]}
                  disabled={busy}
                  onPress={payWithPaypal}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <View style={styles.paypalLogoRow}>
                      <Text style={styles.paypalLogoPay}>Pay</Text>
                      <Text style={styles.paypalLogoPal}>Pal</Text>
                    </View>
                  )}
                </Pressable>

                {/* Secondary — same PayPal flow, framed as "debit/credit
                    card" so users who don't have a PayPal account still
                    feel invited to continue. */}
                <Pressable
                  style={({ pressed }) => [
                    styles.cardSecondary,
                    pressed && styles.pressedButton,
                    busy && { opacity: 0.7 },
                  ]}
                  disabled={busy}
                  onPress={payWithPaypal}
                >
                  <Ionicons name="card-outline" size={18} color="#5A3700" />
                  <Text style={styles.cardSecondaryText}>
                    Pay with Debit or Credit Card
                  </Text>
                </Pressable>

                <Text style={styles.payCardHint}>
                  You'll be sent to a secure PayPal page. We never see your
                  card number — PayPal processes the transaction and sends us
                  a confirmation.
                </Text>
              </View>
            ) : (
              <View style={styles.payCard}>
                <Text style={styles.payCardTitle}>How would you like to pay?</Text>

                {/* Real PayPal first on native too, with the option to use
                    Apple/Google Pay underneath. */}
                <Pressable
                  style={({ pressed }) => [
                    styles.paypalPrimary,
                    pressed && styles.pressedButton,
                    busy && { opacity: 0.7 },
                  ]}
                  disabled={busy}
                  onPress={payWithPaypal}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <View style={styles.paypalLogoRow}>
                      <Text style={styles.paypalLogoPay}>Pay</Text>
                      <Text style={styles.paypalLogoPal}>Pal</Text>
                    </View>
                  )}
                </Pressable>

                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>or</Text>
                  <View style={styles.orLine} />
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.applePay,
                    pressed && styles.pressedButton,
                    busy && { opacity: 0.7 },
                  ]}
                  disabled={busy}
                  onPress={() => payWithMobile('apple_pay')}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="logo-apple" size={18} color="#FFFFFF" />
                      <Text style={styles.applePayText}>Pay</Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.googlePay,
                    pressed && styles.pressedButton,
                    busy && { opacity: 0.7 },
                  ]}
                  disabled={busy}
                  onPress={() => payWithMobile('google_pay')}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="logo-google" size={16} color="#FFFFFF" />
                      <Text style={styles.googlePayText}>Pay</Text>
                    </>
                  )}
                </Pressable>

                <Text style={styles.payCardHint}>
                  You'll be sent to a secure PayPal page. We never see your
                  card number — PayPal processes the transaction and sends us
                  a confirmation.
                </Text>
              </View>
            )}

            {/* Status / error inline. Status is the transient "Connecting
                to PayPal…" message; error is a hard fail. */}
            {statusMsg ? (
              <View style={styles.statusBox}>
                <ActivityIndicator color={PINK} size="small" />
                <Text style={styles.statusText}>{statusMsg}</Text>
              </View>
            ) : null}

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color="#DC2626"
                />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Trust strip — looks like the badges PayPal itself shows on
                its real checkout. Keeps everything on-brand pink. */}
            <View style={styles.trustStrip}>
              <Trust icon="lock-closed-outline" text="256-bit SSL" />
              <Trust icon="shield-checkmark-outline" text="Buyer Protection" />
              <Trust icon="happy-outline" text="Refund within 7 days" />
            </View>

            <Pressable
              style={styles.changePlanButton}
              onPress={() =>
                router.replace({
                  pathname: '/choose-plan',
                  params: { type, token: tokenParam },
                })
              }
            >
              <Ionicons name="swap-horizontal-outline" size={14} color={PINK} />
              <Text style={styles.changePlanText}>Change plan</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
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
    maxWidth: 560,
    alignSelf: 'center',
    gap: 16,
  },
  heading: { gap: 6 },
  title: {
    fontSize: isWeb ? 28 : 24,
    fontFamily: FONT,
    color: TEXT_DARK,
  },
  subtitle: {
    fontSize: 13,
    color: TEXT_MUTED,
    fontFamily: FONT,
    lineHeight: 19,
  },

  /* ── Order summary card ── */
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
    overflow: 'hidden',
    position: 'relative',
  },
  summaryAccent: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    height: 60,
    backgroundColor: PINK_LIGHT,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  summaryIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryHeaderText: {
    fontFamily: FONT,
    fontSize: 13,
    color: PINK,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    gap: 12,
  },
  summaryPlanTitle: {
    fontFamily: FONT,
    fontSize: 15,
    color: TEXT_DARK,
    fontWeight: '900',
    marginBottom: 2,
  },
  summaryPlanSub: {
    fontFamily: FONT,
    fontSize: 12,
    color: TEXT_MUTED,
  },
  summaryPrice: {
    fontFamily: FONT,
    fontSize: 18,
    color: TEXT_DARK,
    fontWeight: '900',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#F1F1F6',
    marginVertical: 8,
  },
  summaryLabel: {
    fontFamily: FONT,
    fontSize: 13,
    color: TEXT_MUTED,
  },
  summaryValue: {
    fontFamily: FONT,
    fontSize: 13,
    color: TEXT_DARK,
    fontWeight: '700',
  },
  totalLabel: {
    fontFamily: FONT,
    fontSize: 14,
    color: TEXT_DARK,
    fontWeight: '900',
  },
  totalValue: {
    fontFamily: FONT,
    fontSize: 20,
    color: PINK,
    fontWeight: '900',
  },

  /* ── Pay card ── */
  payCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
    gap: 10,
  },
  payCardTitle: {
    fontFamily: FONT,
    fontSize: 14,
    color: TEXT_DARK,
    fontWeight: '900',
    marginBottom: 4,
  },
  payCardHint: {
    fontFamily: FONT,
    fontSize: 11.5,
    color: TEXT_MUTED,
    lineHeight: 17,
    marginTop: 6,
    textAlign: 'center',
  },

  // Brand-pink primary button. The original was PayPal-yellow which
  // clashed with the rest of the SkillBridge palette — the user asked
  // for a colour that fits the app. The text still reads "PayPal" with
  // the same two-tone italic word-mark, just inverted onto a pink
  // background (white "Pay" + soft white "Pal") so it's recognisable
  // as PayPal without breaking the brand.
  paypalPrimary: {
    height: 54,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    shadowColor: PINK,
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  paypalLogoRow: { flexDirection: 'row', alignItems: 'baseline' },
  paypalLogoPay: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    fontStyle: 'italic',
    fontFamily: FONT,
  },
  paypalLogoPal: {
    color: '#FFE4EE',
    fontSize: 20,
    fontWeight: '900',
    fontStyle: 'italic',
    fontFamily: FONT,
  },

  // Secondary — warm gold (the same #E0B344 used on the renewal /
  // requested-job accents elsewhere in the app), so the second
  // payment option reads as "different choice, still on-brand" rather
  // than dropping in a foreign PayPal-blue. Soft gold shadow gives
  // it the same lifted feel as the pink primary above.
  cardSecondary: {
    height: 52,
    borderRadius: 14,
    backgroundColor: '#E0B344',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    shadowColor: '#C28A20',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  cardSecondaryText: {
    color: '#5A3700',
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: '900',
  },

  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 4,
  },
  orLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5E7EB',
  },
  orText: {
    fontFamily: FONT,
    fontSize: 11,
    color: TEXT_MUTED,
    fontWeight: '900',
    textTransform: 'uppercase',
  },

  applePay: {
    height: 48,
    borderRadius: 12,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  applePayText: {
    color: '#FFFFFF',
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: '900',
  },
  googlePay: {
    height: 48,
    borderRadius: 12,
    backgroundColor: '#1A1A1A',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  googlePayText: {
    color: '#FFFFFF',
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: '900',
  },

  /* ── Status & error ── */
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  statusText: {
    color: PINK,
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: '800',
    flex: 1,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    color: '#B91C1C',
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: '800',
    flex: 1,
    lineHeight: 18,
  },

  /* ── Trust strip ── */
  trustStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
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

  changePlanButton: {
    marginTop: 4,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  changePlanText: {
    color: PINK,
    fontFamily: FONT,
    fontSize: 12.5,
    fontWeight: '900',
  },

  pressedButton: { transform: [{ scale: 0.99 }], opacity: 0.9 },
});
