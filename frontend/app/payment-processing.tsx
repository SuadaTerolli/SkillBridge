/**
 * /payment-processing
 *
 * Interstitial screen shown after PayPal sandbox redirects back to our app.
 * It calls POST /api/signup/paypal/confirm and routes the user to either:
 *   • /account-created   (success — proper table is filled, can sign in)
 *   • /payment           (failure — show error, let them retry)
 *
 * The /payment screen no longer does the confirm itself — by jumping to
 * this dedicated processing page first, the user sees a clear "Confirming
 * your payment…" state instead of the original payment buttons / error
 * juxtaposition.
 */

import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
import AuthLayout from '../components/AuthLayout';
import { apiFetch } from '../lib/api';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

export default function PaymentProcessingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  // NOTE: we used to block this whole effect behind a
  // `useRootNavigationState().key` gate so router.replace couldn't fire
  // before the navigator was mounted. That gate sometimes never resolved
  // on PayPal-cold-load and the confirm call NEVER reached the backend
  // — the user paid but no account was created. The right shape is:
  //   1) Fire /api/signup/paypal/confirm IMMEDIATELY on mount (so the
  //      backend creates the auth.users + business/other_users rows no
  //      matter what happens on the frontend after).
  //   2) Defer the post-success router.replace via setTimeout(0) so it
  //      lands after the current render tick — same fix as in
  //      lib/authRoute.ts. That alone is enough to avoid the "Attempted
  //      to navigate before mounting" error without risking the confirm
  //      call being skipped.
  const token = String(params.token || '');
  const paymentId = String(params.paymentId || '');
  // mode === 'renew' → authenticated /api/payments/confirm path used by
  // an already-signed-in user renewing or changing plan.
  // mode (default)   → /api/signup/paypal/confirm (pay-first signup).
  const mode = String(params.mode || '');
  const planParam = String(params.plan || '');
  // Preserve the original userType (business | user) so a payment-retry
  // routes the user back to their actual plan picker — not always 'business'.
  const userType = String(params.type || params.userType || 'business');
  const [error, setError] = useState<string | null>(null);
  const handledRef = useRef(false);

  useEffect(() => {
    // Fire the confirm immediately on mount. The handledRef guard is
    // the only thing preventing duplicate calls — React StrictMode in
    // dev runs the effect twice, and the user could in theory reload
    // the page mid-flight. The navigation that runs AFTER the await is
    // wrapped in safeReplace below (setTimeout 0) so we never call
    // router.replace before the root layout is mounted.
    if (handledRef.current) return;
    handledRef.current = true;

    const isRenew = mode === 'renew';

    if (!paymentId) {
      setError(
        'Missing PayPal payment info. Open this page from the PayPal redirect — ' +
          'don\'t reload it manually.',
      );
      return;
    }
    if (!isRenew && !token) {
      setError(
        'Missing PayPal payment info. Open this page from the PayPal redirect — ' +
          'don\'t reload it manually.',
      );
      return;
    }

    // Defer-navigation helper. setTimeout(0) bumps the navigation
    // call to the next microtask so any in-flight render or layout
    // transition can finish first; combined with the navReady gate
    // above, this closes the race that throws "Attempted to navigate
    // before mounting the Root Layout component" when Supabase's auth
    // state change fires SIGNED_IN at the same moment we try to land
    // on /account-created.
    const safeReplace = (target: any) => {
      setTimeout(() => {
        try {
          router.replace(target);
        } catch (e) {
          console.warn('[payment-processing] navigation deferred and still failed:', e);
        }
      }, 0);
    };

    (async () => {
      try {
        if (isRenew) {
          const planType =
            planParam.toUpperCase() === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
          const userTypeBackend =
            userType === 'business' ? 'BUSINESS' : 'OTHER_USER';
          console.log('[payment-processing] renew confirm starting:', {
            planType, userTypeBackend, paymentId,
          });
          await apiFetch('/api/payments/confirm', {
            method: 'POST',
            body: JSON.stringify({
              paymentProvider: 'PAYPAL',
              planType,
              userType: userTypeBackend,
              providerTransactionId: paymentId,
            }),
          });
          console.log('[payment-processing] renew confirm OK');

          if (typeof window !== 'undefined') {
            window.history.replaceState(
              {},
              '',
              window.location.origin + window.location.pathname,
            );
          }

          safeReplace(
            userType === 'business'
              ? ('/business/profile' as any)
              : ('/other-user/profile' as any),
          );
          return;
        }

        console.log('[payment-processing] signup confirm starting:', {
          token, paymentId,
        });
        const result = await apiFetch('/api/signup/paypal/confirm', {
          method: 'POST',
          body: JSON.stringify({ token, paypalPaymentId: paymentId }),
        });
        console.log('[payment-processing] signup confirm OK:', result);

        const stored = JSON.parse(
          (await AsyncStorage.getItem('pendingRegistration')) || '{}',
        );
        const email = stored?.email ?? result?.email;
        await AsyncStorage.removeItem('pendingRegistration');

        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', window.location.origin + window.location.pathname);
        }

        safeReplace({
          pathname: '/account-created',
          params: {
            email: email ?? '',
            userType: result?.userType ?? '',
          },
        });
      } catch (err: any) {
        console.error('[payment-processing] confirm threw:', err);
        setError(err?.message ?? 'Payment confirmation failed.');
      }
    })();
    // handledRef guards against React StrictMode running the effect
    // twice and against any subsequent param change re-triggering the
    // confirm call.
  }, [token, paymentId, mode, planParam, userType, router]);

  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <View style={styles.page}>
        {!error ? (
          <>
            <View style={styles.iconOuter}>
              <View style={styles.iconInner}>
                <Ionicons name="card-outline" size={36} color={PINK} />
              </View>
            </View>
            <View style={styles.chip}>
              <ActivityIndicator color={PINK} size="small" />
              <Text style={styles.chipText}>Confirming with PayPal</Text>
            </View>
            <Text style={styles.title}>Finishing your payment</Text>
            <Text style={styles.subtitle}>
              PayPal sent us back. We're verifying the transaction and setting
              up your account — this usually takes a few seconds. Please don't
              close this tab.
            </Text>
          </>
        ) : (
          <>
            <View style={styles.iconOuterError}>
              <View style={styles.iconInnerError}>
                <Ionicons name="alert-circle-outline" size={36} color="#DC2626" />
              </View>
            </View>
            <Text style={styles.title}>Payment didn't go through</Text>
            <Text style={styles.subtitle}>{error}</Text>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
              ]}
              onPress={() =>
                router.replace({
                  pathname: '/choose-plan',
                  params: { type: userType, token },
                })
              }
            >
              <Ionicons name="refresh-outline" size={16} color="#FFFFFF" />
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
            <Pressable
              style={styles.altButton}
              onPress={() => router.replace('/auth/sign-in')}
            >
              <Text style={styles.alt}>Go to Sign In</Text>
            </Pressable>
          </>
        )}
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
  // Pink ring around an inner pink-light circle — same celebratory feel
  // as the account-approved icon. The inner icon stays the brand pink.
  iconOuter: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  iconInner: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Same shape for the error state but with red instead of pink.
  iconOuterError: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  iconInnerError: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#FFFFFF',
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
    marginBottom: 4,
  },
  chipText: {
    color: PINK,
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: '900',
  },
  title: {
    fontSize: isWeb ? 26 : 22,
    fontFamily: FONT,
    color: '#100525',
    textAlign: 'center',
    fontWeight: '900',
  },
  subtitle: {
    fontSize: 14,
    fontFamily: FONT,
    color: '#6B7280',
    textAlign: 'center',
    maxWidth: 460,
    lineHeight: 21,
  },
  button: {
    marginTop: 16,
    height: 50,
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
  altButton: {
    marginTop: 4,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  alt: {
    color: PINK,
    fontSize: 13,
    fontFamily: FONT,
    fontWeight: '900',
  },
});
