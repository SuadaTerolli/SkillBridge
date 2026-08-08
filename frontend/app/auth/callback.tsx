/**
 * /auth/callback
 *
 * Google OAuth landing page. The user arrives here with `?code=…`
 * after Google redirects back.
 *
 * The whole sign-in path is driven SYNCHRONOUSLY from this page —
 * we don't sit and wait on Supabase's SIGNED_IN listener to fire,
 * because the listener was occasionally missing the event and
 * leaving the user staring at a stuck spinner / diagnostic page.
 * Instead:
 *
 *   1. If a session is already present (auto-detection beat us
 *      here), grab its access token and route the user immediately.
 *   2. Otherwise, read `?code=` from the URL and call
 *      `supabase.auth.exchangeCodeForSession(code)` ourselves.
 *   3. With the token from the exchange response, call the shared
 *      `routeAfterSignIn` helper — same path the email/password
 *      sign-in uses. Existing users land on their role page; new
 *      Google users land on /auth/sign-up to pick a role.
 *   4. If anything fails for any reason, we silently navigate back
 *      to '/' (the welcome page). No diagnostic page, no scary
 *      error wall — the user can just try again.
 */
import { useEffect } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { supabase } from '../../lib/supabase';
import { routeAfterSignIn, resetSignInGuard } from '../../lib/authRoute';

const PINK = '#FF0062';
const FONT = 'NexaXBold';

export default function AuthCallbackScreen() {
  useEffect(() => {
    // Reset the module-level guard once before we start — Google
    // sign-out → sign-in always wants a fresh handle on the next
    // session. We then call routeAfterSignIn WITHOUT a handledRef
    // so it uses the same module-level guard the email/password
    // sign-in and the SIGNED_IN listener both use, which is what
    // prevents the listener from re-running the routing after we
    // already did it here.
    resetSignInGuard();

    (async () => {
      // Hard cap reduced from 10s → 4s. The user perceived "10
      // seconds before something happens" as the page hanging.
      // 4 seconds is enough for a healthy code-exchange round
      // trip and still bounces back to welcome if every other
      // path silently fails.
      const watchdog = setTimeout(() => {
        try { router.replace('/' as any); } catch { /* ignore */ }
      }, 4000);

      try {
        // (1) Fast path — Supabase's auto-detector may have already
        // exchanged the code into a session by the time this page
        // mounts. If so, just route off it.
        const { data: existing } = await supabase.auth.getSession();
        if (existing?.session?.access_token) {
          await routeAfterSignIn(existing.session.access_token, undefined, true);
          return;
        }

        // (2) Pull the code out of the URL and exchange it
        // ourselves. This is the path that makes "log in with
        // Google" work on the second, third, Nth attempt after a
        // sign-out — we don't rely on the global SIGNED_IN listener
        // catching anything; we drive the routing right here.
        if (Platform.OS !== 'web' || typeof window === 'undefined') {
          // Native flow runs the exchange inside lib/googleSignIn
          // before navigating here — if there's no session by now
          // something went wrong, send the user back to welcome.
          router.replace('/' as any);
          return;
        }

        const url = new URL(window.location.href);
        const code = url.searchParams.get('code');
        if (!code) {
          // No code = no in-flight OAuth round-trip; user opened
          // this URL directly or already-finished sign-in landed
          // them here without a code (rare). Welcome page.
          router.replace('/' as any);
          return;
        }

        // Mobile-UA app handoff. Most email clients won't linkify a
        // `skillbridge://` URL, so Supabase emails always send the
        // user to this `https://…/auth/callback?code=…` page in the
        // browser even when they have the native app installed. We
        // try to open the app by setting window.location to the
        // custom scheme; if the OS swaps to the app the page goes
        // hidden and we abort the web exchange (the app's native
        // deep-link handler in _layout.tsx will pick up the same
        // ?code= and finish the sign-in). If the app isn't installed
        // the page stays visible and the regular web exchange below
        // continues after a short wait — so this is a pure
        // enhancement, never a regression for users without the app.
        try {
          const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '';
          const isMobileUA = /iPhone|iPad|iPod|Android/i.test(ua);
          if (isMobileUA) {
            let appOpened = false;
            const onVis = () => {
              if (typeof document !== 'undefined'
                  && document.visibilityState === 'hidden') {
                appOpened = true;
              }
            };
            if (typeof document !== 'undefined') {
              document.addEventListener('visibilitychange', onVis);
            }
            // Trigger the OS hand-off. Preserves ?code=…&state=… so
            // the native handler has everything it needs.
            window.location.href = `skillbridge://auth/callback${window.location.search}`;
            // Give the OS up to 1.5 s to swap before we fall back to
            // the web exchange. If we never see visibilitychange the
            // app isn't installed (or is installed but didn't claim
            // the scheme) and we proceed with the web flow.
            await new Promise((r) => setTimeout(r, 1500));
            if (typeof document !== 'undefined') {
              document.removeEventListener('visibilitychange', onVis);
            }
            if (appOpened) {
              // App took over — don't run the web exchange, which
              // would consume the one-shot ?code= and stop the
              // native side from being able to.
              return;
            }
          }
        } catch { /* fall through to web exchange */ }

        const { data: exchanged, error } = await supabase.auth
          .exchangeCodeForSession(code);
        if (error || !exchanged?.session?.access_token) {
          // Exchange failed (stale verifier, network blip, code
          // already used by a previous attempt, etc.). Bounce to
          // the welcome page. No scary diagnostic UI.
          router.replace('/' as any);
          return;
        }

        // Clear ?code= out of the address bar so a refresh doesn't
        // try to re-exchange the now-spent code.
        try {
          const cleanUrl = window.location.origin + window.location.pathname;
          window.history.replaceState({}, '', cleanUrl);
        } catch { /* ignore */ }

        // (3) Drive the routing ourselves — same module-level guard
        // means the SIGNED_IN listener no-ops when it fires later.
        await routeAfterSignIn(exchanged.session.access_token, undefined, true);
      } catch {
        // (4) Anything else → welcome page. No diagnostics.
        try { router.replace('/' as any); } catch { /* ignore */ }
      } finally {
        clearTimeout(watchdog);
      }
    })();
  }, []);

  return (
    <View style={styles.page}>
      <ActivityIndicator color={PINK} />
      <Text style={styles.text}>Signing you in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 22, gap: 12, backgroundColor: '#FFFFFF',
  },
  text: { color: '#374151', fontSize: 14, fontFamily: FONT, textAlign: 'center' },
});
