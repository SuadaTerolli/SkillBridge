import * as Linking from 'expo-linking';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { LogBox, Platform, View } from 'react-native';
import {
  clearStaleAuthSession,
  isInvalidRefreshTokenError,
  supabase,
} from '../lib/supabase';
import { routeAfterSignIn, resetSignInGuard } from '../lib/authRoute';
import SplashOverlay from '../components/SplashOverlay';
import { PrettyAlertHost } from '../components/PrettyAlert';
import './global.css';

// Silence the cold-start "Invalid Refresh Token" LogBox warning.
//
// On native, when the app re-opens with a Supabase session whose
// refresh token has been invalidated (signed out elsewhere, project
// restarted in dev, password rotated), supabase-js logs the error
// to console.error BEFORE our auth-state-change handler can clear
// the stale storage. We already handle the error silently — the
// user simply lands on the sign-in screen — but LogBox still pops
// a red console card on top of the welcome page, which looks like
// a real crash. This filter hides the warning without affecting
// any other error handling.
LogBox.ignoreLogs([
  'Invalid Refresh Token',
  'Refresh Token Not Found',
  'AuthApiError',
  // expo-splash-screen throws when hideAsync is called for a view
  // controller it never registered a splash for — happens on iOS when
  // expo-image-picker swaps in its own controller. We swallow the
  // rejection where it's raised; silencing it here also covers any
  // other path that might bubble it.
  'No native splash screen registered for given view controller',
  'SplashScreen.show',
]);

// On native, the splash screen hides automatically after first paint.
// We previously kept it pinned with preventAutoHideAsync() so the
// custom NexaXBold font could load before the welcome page appeared,
// but that meant the splash sat on screen for the entire .ttf fetch.
// We now let the splash auto-hide and accept a tiny font swap once
// NexaXBold finishes loading in the background — first paint feels
// instant instead of stuck.

export default function RootLayout() {
  // ─── Font loading guard ────────────────────────────────────────────
  // The bundled `assets/fonts/Nexa-XBold.ttf` is currently a 0-byte
  // placeholder (the real font file hasn't been committed). On web,
  // handing an empty asset to expo-font's `useFonts` causes the
  // FontFace load to reject and — depending on browser timing — can
  // race against the Expo Router boot, leaving the page stuck on the
  // white initial paint. To make the first page show up reliably:
  //   • On WEB we skip the custom font entirely. Every `fontFamily:
  //     'NexaXBold'` reference across the app falls back to the
  //     system stack, which is what we want until a real .ttf is
  //     supplied.
  //   • On NATIVE we still attempt to load it, but we treat
  //     `fontError` as "loaded" so the app never sits forever on the
  //     splash if the file is bad.
  // Replace this block with the original single-line useFonts call
  // once a real Nexa-XBold.ttf is committed to assets/fonts/.
  const [nativeFontsLoaded, nativeFontError] = useFonts(
    Platform.OS === 'web'
      ? {}
      : { NexaXBold: require('../assets/fonts/Nexa-XBold.ttf') },
  );
  const fontsLoaded = Platform.OS === 'web' ? true : nativeFontsLoaded;
  const fontError = Platform.OS === 'web' ? null : nativeFontError;

  // Render immediately on web — the splash screen there is just the
  // initial white viewport, which doesn't need gating. On native,
  // hide the splash as soon as fonts are ready (or have errored).
  // No more 600ms hard wait.
  const ready = Platform.OS === 'web' ? true : (fontsLoaded || !!fontError);

  // In-app splash gate (mobile only). Lives for ~900 ms after the
  // native expo-splash-screen hides so the user sees the brand
  // logo + slogan beat before landing on the welcome page. On web
  // the +html.tsx splash already handles this — SplashOverlay
  // returns null on web, but we still keep the gate true so the
  // first render doesn't flicker the layout.
  const [splashGone, setSplashGone] = useState(false);

  // Per-instance guard kept for the deep-link handler below; the
  // module-level `handled` in lib/authRoute.ts is the source of
  // truth across all sign-in entry points (sign-in form, OAuth
  // callback, deep link, SIGNED_IN listener), so whichever path
  // fires first wins and the others no-op. This local ref stays
  // for backwards compatibility with the deep-link signature.
  const handledRef = useRef(false);

  useEffect(() => {
    if (ready) {
      // SplashScreen.hideAsync rejects when no native splash is registered
      // for the current view controller — this happens on iOS the moment
      // expo-image-picker pushes its own controller (the picker opens, our
      // root view controller changes, and any subsequent hideAsync call
      // throws "No native splash screen registered for given view
      // controller. Call 'SplashScreen.show' for given view controller
      // first."). Swallow that — the splash is already gone, the error
      // is purely informational, and surfacing it pops a red LogBox card
      // on top of the picker which the user reported.
      SplashScreen.hideAsync().catch(() => { /* already hidden */ });
    }
  }, [ready]);

  useEffect(() => {
    if (!fontsLoaded && !fontError) return;

    const handleNativeUrl = async (url: string) => {
      if (Platform.OS === 'web') return;
      if (!url || !url.includes('skillbridge://')) return;
      const parsed = Linking.parse(url);
      const code = parsed.queryParams?.code as string | undefined;
      if (!code) return;

      // Distinguish recovery (password-reset) deep links from regular
      // sign-in deep links. Recovery URLs come in as
      //   skillbridge://auth/reset-password?code=…
      // and need the user routed to the reset-password screen so they
      // can pick a new password — NOT to their normal landing page.
      // Sign-in / OAuth-callback URLs use
      //   skillbridge://auth/callback?code=…
      // and should go through the normal routing.
      const path = (parsed.path || '').toLowerCase();
      const isRecovery = path.includes('reset-password')
        || path.includes('recover');

      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.session) {
        if (isRecovery) {
          // Send the user to the recovery screen. The screen reads
          // the session and renders the "Set a new password" form.
          try { router.replace('/auth/reset-password'); } catch { /* ignore */ }
          return;
        }
        await routeAfterSignIn(data.session.access_token, handledRef);
        return;
      }

      // Exchange failed — the most common cause on native is that
      // Supabase's PKCE code-verifier for this flow is no longer in
      // AsyncStorage (Expo Go hot-reload, app backgrounded for too
      // long, the browser tab survived a JS-thread reset, etc.). We
      // silently sweep every orphaned `…-code-verifier` key so the
      // user's NEXT tap on Sign in / Continue with Google starts
      // from a clean slate. No popup, no scary diagnostic — the user
      // arrived here via a deep link, they didn't even know an
      // exchange ran.
      const msg = String(error?.message ?? '').toLowerCase();
      if (
        msg.includes('code verifier')
        || msg.includes('code_verifier')
        || msg.includes('pkce')
      ) {
        try {
          const AsyncStorage = (
            await import('@react-native-async-storage/async-storage')
          ).default;
          const keys = await AsyncStorage.getAllKeys();
          const drop = keys.filter(
            (k) => k.includes('code-verifier') || k.endsWith('-code-verifier'),
          );
          if (drop.length) await AsyncStorage.multiRemove(drop);
        } catch { /* best-effort */ }
      }
    };

    const sub = Linking.addEventListener('url', ({ url }) => handleNativeUrl(url));
    Linking.getInitialURL().then((url) => {
      if (url) handleNativeUrl(url);
    });

    // ────────────────────────────────────────────────────────────────────
    // Global "invalid refresh token" guard.
    //
    // When Supabase tries to silently refresh a session whose refresh token
    // has been invalidated (signed out elsewhere, password rotated, project
    // restarted in dev), it throws
    //   AuthApiError: Invalid Refresh Token: Refresh Token Not Found
    // and the dev console fills with red banners. The user is effectively
    // signed out anyway. Catch every error that bubbles through the global
    // unhandled-promise channel and, when it matches that pattern, wipe
    // the bad session and send the user back to /auth/sign-in.
    //
    // We attach this on every mount; React's `useEffect` cleanup removes
    // it again so we don't pile listeners.
    // ────────────────────────────────────────────────────────────────────
    const onUnhandledRejection = async (event: any) => {
      const reason = (event && (event.reason || event)) ?? null;
      if (isInvalidRefreshTokenError(reason)) {
        await clearStaleAuthSession();
        // Don't navigate away if we're in the middle of an OAuth
        // callback — the /auth/callback page is actively exchanging
        // the new code for a session and a navigate here would
        // interrupt that and drop the user back at sign-in with
        // nothing happening. Same for /auth/reset-password (the
        // recovery flow has its own state to keep).
        const inOauth = Platform.OS === 'web'
          && typeof window !== 'undefined'
          && (window.location.pathname.includes('/auth/callback')
              || window.location.pathname.includes('/auth/reset-password'));
        if (!inOauth) {
          try { router.replace('/auth/sign-in'); } catch { /* ignore */ }
        }
        // Stop the LogBox red overlay — the user doesn't need to see this.
        if (event && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
      }
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('unhandledrejection', onUnhandledRejection);
    }
    // On native, Supabase emits the same error through onAuthStateChange's
    // INITIAL_SESSION event with a null session — the listener below also
    // handles that case.

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      // Token refresh failures arrive as TOKEN_REFRESHED + null session OR
      // INITIAL_SESSION + null session on app restart. Both mean the user
      // is effectively signed out — clear the stale storage so Supabase
      // stops retrying the dead refresh token on every render.
      if ((event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') && !session) {
        await clearStaleAuthSession();
        // Don't force navigation here: an unauthenticated user on the
        // welcome page should stay there.
        return;
      }

      // Recovery link clicked from a password-reset email — Supabase fires
      // PASSWORD_RECOVERY (and on some versions SIGNED_IN too). Always send
      // the user to /auth/reset-password and skip the normal post-signin
      // routing — they're not really signing in, just setting a new password.
      if (event === 'PASSWORD_RECOVERY') {
        try { router.replace('/auth/reset-password'); } catch {}
        return;
      }
      if (event === 'SIGNED_IN' && session) {
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          // Strip ?code=… from the URL bar so the user doesn't see it.
          const cleanUrl = window.location.origin + window.location.pathname;
          window.history.replaceState({}, '', cleanUrl);
          // If we're already on the reset-password page, the user came in
          // via a recovery link — don't bounce them somewhere else.
          if (window.location.pathname.includes('/auth/reset-password')) {
            return;
          }
        }
        // No handledRef arg — let routeAfterSignIn use the
        // module-level guard. If the sign-in form already drove
        // the routing, this call no-ops; otherwise (e.g. session
        // restored on cold start) the listener takes over.
        await routeAfterSignIn(session.access_token);
      } else if (event === 'SIGNED_OUT') {
        // Reset both the local deep-link guard and the module-level
        // guard so the next sign-in re-runs the handler.
        handledRef.current = false;
        resetSignInGuard();
      }
    });

    return () => {
      sub.remove();
      authListener.subscription.unsubscribe();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('unhandledrejection', onUnhandledRejection);
      }
    };
  }, [fontsLoaded, fontError]);

  // Old check returned null until the font was loaded, which blocked
  // the first paint for the whole .ttf fetch. We now bail out only if
  // the font hasn't loaded AND the 600ms grace period hasn't elapsed.
  // This makes the welcome page show up quickly on cold-cache loads.
  if (!ready) {
    return null;
  }

  // Snappier transitions everywhere:
  //   • animation: 'fade'          — no slide, no spring, just a quick crossfade
  //   • animationDuration: 140ms   — well under the "feels-laggy" threshold
  //   • gestureEnabled: false      — kills the swipe-back gesture on iOS so
  //                                   navigation never has to wait on it
  return (
    // Root wrapper bg = pink so any moment Stack hasn't painted yet
    // shows the same wash the HTML body already has. The user
    // reported a "white eternity" on web because react-navigation's
    // Stack defaults to a white screen container that briefly paints
    // over the pink body until the first screen renders.
    <View style={{ flex: 1, backgroundColor: '#FFF7FB' }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          animationDuration: 140,
          gestureEnabled: false,
          // Pink wash on the screen container too — same reason as
          // the wrapper bg above. Stops the brief white flash
          // between the Stack mounting and the active screen
          // painting its own background.
          contentStyle: { backgroundColor: '#FFF7FB' },
        }}
      />
      {/* Branded splash that fades over the first screen for ~900 ms
          on cold launch. SplashOverlay returns null on web (the
          +html.tsx splash already covered that path) so this layer
          is mobile-only. We unmount completely once it finishes so
          it doesn't keep ticking spinner animations after fade. */}
      {!splashGone ? (
        <SplashOverlay onFinish={() => setSplashGone(true)} />
      ) : null}
      {/* Branded pretty-alert modal host — mounted once at the root so
          any screen can pop a pink, themed congratulation/warning via
          `prettyAlert({...})` instead of the bare native Alert.alert /
          window.alert dialogs. */}
      <PrettyAlertHost />
    </View>
  );
}

// `routeAfterSignIn` lives in lib/authRoute.ts now — both this
// listener and /auth/callback import the same helper so the OAuth
// callback can drive the routing deterministically instead of
// waiting on SIGNED_IN to bubble back through the listener.

