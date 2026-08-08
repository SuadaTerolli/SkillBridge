import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { supabase } from './supabase';

/**
 * Wipe Supabase's PKCE code-verifier entries from AsyncStorage / localStorage.
 *
 * Supabase stores the per-flow verifier under a `sb-*-auth-token-code-verifier`
 * key. When the flow gets interrupted (the user backgrounded Expo Go for too
 * long, hot-reload threw the in-memory state, the redirect arrived on a
 * different storage namespace, etc.) the verifier sticks around and the next
 * `exchangeCodeForSession` call blows up with "PKCE code verifier not found in
 * storage." Wiping the orphaned key lets the next sign-in attempt start
 * clean.
 */
async function clearStalePkceVerifiers(): Promise<void> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      const ls = window.localStorage;
      const drop: string[] = [];
      for (let i = 0; i < ls.length; i++) {
        const key = ls.key(i);
        if (key && (key.includes('code-verifier') || key.endsWith('-code-verifier'))) {
          drop.push(key);
        }
      }
      drop.forEach((k) => {
        try { ls.removeItem(k); } catch { /* ignore */ }
      });
      return;
    }
    const keys = await AsyncStorage.getAllKeys();
    const drop = keys.filter(
      (k) => k.includes('code-verifier') || k.endsWith('-code-verifier'),
    );
    if (drop.length) await AsyncStorage.multiRemove(drop);
  } catch {
    /* best-effort cleanup — never throw */
  }
}

/**
 * Sign in with Google via Supabase OAuth — same UX on web and native.
 *
 * WEB:
 *   We just call supabase.auth.signInWithOAuth({ provider: 'google', ... }).
 *   Supabase navigates the browser to Google, Google redirects back to our
 *   /auth/callback URL with a ?code=… param, and the global supabase client
 *   (which has detectSessionInUrl: true on web) automatically exchanges
 *   that code for a session. The SIGNED_IN listener in _layout.tsx then
 *   routes the user to the right place.
 *
 * NATIVE:
 *   Supabase's signInWithOAuth on native does NOT auto-open the browser —
 *   it just returns the authorisation URL. We have to:
 *     1. Pass `skipBrowserRedirect: true` so we get the URL out.
 *     2. Open the URL with expo-web-browser's openAuthSessionAsync, which
 *        opens a system Safari/Chrome tab and waits for the redirect back
 *        to our `skillbridge://auth/callback` deep link.
 *     3. Extract the `?code=…` from the returned URL.
 *     4. Hand the code to supabase.auth.exchangeCodeForSession so the
 *        SIGNED_IN listener fires the same way as on web.
 *
 *   The app.json `scheme: "skillbridge"` plus Linking handling in
 *   _layout.tsx makes the deep-link round-trip work without extra config.
 */
export async function signInWithGoogle(): Promise<{ error?: string }> {
  const supabaseConfigured =
    !!process.env.EXPO_PUBLIC_SUPABASE_URL
    && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder');
  if (!supabaseConfigured) {
    return {
      error:
        'Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and ' +
        'EXPO_PUBLIC_SUPABASE_ANON_KEY in the frontend .env, then restart Expo.',
    };
  }

  // Pre-flight cleanup removed from the click path.
  //
  // Previously this awaited supabase.auth.getSession() (which on web
  // with detectSessionInUrl:true blocks on the GoTrueClient init
  // lock — 30-200 ms cold) and then optionally awaited
  // signOut({scope:'local'}) (another 50-200 ms of localStorage
  // churn). Both ran BEFORE the OAuth redirect, so the user clicked
  // the button and stared at a frozen UI for ~250 ms before
  // anything moved.
  //
  // On a fresh sign-in there's nothing to clean up. On a re-sign-in
  // (signed-in user clicks Google again) the new PKCE verifier
  // overwrites the old one anyway, and Supabase's OAuth flow
  // tolerates an existing session — the new SIGNED_IN event simply
  // supersedes the old one. So the only behaviour we lose by
  // dropping the pre-flight is the local storage cleanup, which
  // happens naturally on the NEXT page load (the auth listener in
  // _layout.tsx clears stale sessions reactively). Net: same
  // correctness, ~250 ms faster click → redirect.

  const redirectTo =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : 'skillbridge://auth/callback';

  if (Platform.OS === 'web') {
    // Browser handles everything — Supabase navigates and the
    // /auth/callback page manually exchanges the code on return.
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) return { error: prettyError(error.message) };
    return {};
  }

  // Native: hand-roll the browser open + code exchange.
  //
  // BEFORE we kick off a new PKCE flow we sweep any orphaned
  // code-verifier keys from AsyncStorage. They're left behind when a
  // previous flow was interrupted (Expo Go hot-reload, app backgrounded
  // mid-OAuth, user killed the browser tab) and would cause the next
  // exchangeCodeForSession to fail with "PKCE code verifier not found
  // in storage." Doing this once at the start means signInWithOAuth's
  // freshly-generated verifier is the only one present when the redirect
  // returns and the exchange runs.
  await clearStalePkceVerifiers();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });
  if (error) return { error: prettyError(error.message) };
  if (!data?.url) return { error: 'Could not start Google sign-in.' };

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success' || !('url' in result)) {
    // User backed out of the browser or it failed — not an error to show.
    return { error: '' };
  }

  const code = extractCode(result.url);
  if (!code) {
    return { error: 'Google did not return an authorisation code.' };
  }

  const { error: exchErr } = await supabase.auth.exchangeCodeForSession(code);
  if (exchErr) {
    // PKCE verifier vanished between the two halves of the flow (almost
    // always Expo Go hot-reload / dev-server reconnect). Clear stale
    // state so the very next tap on "Continue with Google" starts clean
    // — and tell the user that's exactly what to do instead of dumping
    // the raw Supabase PKCE diagnostic on them.
    if (isPkceVerifierError(exchErr.message)) {
      await clearStalePkceVerifiers();
      return {
        error:
          "We couldn't finish the Google sign-in this time. Tap " +
          '"Continue with Google" once more — it should work right away.',
      };
    }
    return { error: prettyError(exchErr.message) };
  }
  return {};
}

/**
 * Detect Supabase's "PKCE code verifier not found in storage" error.
 *
 * The exact wording varies across supabase-js minor versions ("code verifier",
 * "code_verifier", "Code Verifier") so we match a couple of substrings
 * case-insensitively. Used to swap the raw diagnostic for a friendlier
 * "tap once more" message in the caller.
 */
function isPkceVerifierError(raw: string | undefined): boolean {
  const msg = (raw ?? '').toLowerCase();
  return (
    msg.includes('code verifier') ||
    msg.includes('code_verifier') ||
    msg.includes('pkce')
  );
}

function extractCode(url: string): string | null {
  // The redirect URL is something like
  //   skillbridge://auth/callback?code=abc&state=xyz
  // Some Supabase configs return the code in the fragment (#code=…) — try
  // both so we don't quietly drop sessions on either flavour.
  try {
    const u = new URL(url);
    const fromQuery = u.searchParams.get('code');
    if (fromQuery) return fromQuery;
    if (u.hash) {
      const hashParams = new URLSearchParams(u.hash.startsWith('#') ? u.hash.slice(1) : u.hash);
      const fromHash = hashParams.get('code');
      if (fromHash) return fromHash;
    }
  } catch {
    // URL parsing can throw on weird schemes — fall through to regex.
  }
  const m = url.match(/[?&#]code=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function prettyError(raw: string | undefined): string {
  const msg = (raw ?? '').toLowerCase();
  if (msg.includes('provider') && msg.includes('not enabled')) {
    return (
      'Google is not enabled in your Supabase project. Enable it in ' +
      'Authentication → Providers → Google.'
    );
  }
  return raw || 'Google sign-in failed.';
}
