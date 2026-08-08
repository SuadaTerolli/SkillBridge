import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

if (!supabaseUrl || supabaseUrl.startsWith('${')) {
  console.warn(
    '[SkillBridge] EXPO_PUBLIC_SUPABASE_URL is not set. ' +
      'Add your real Supabase URL to the .env file.'
  );
}

/**
 * Supabase client.
 *
 * Web:    detectSessionInUrl = true so that when the user clicks the email
 *         confirmation link (which redirects to our app with ?code=...),
 *         Supabase automatically exchanges the code for a session, fires
 *         onAuthStateChange("SIGNED_IN", ...), and then app/_layout.tsx
 *         finishes the registration on the backend.
 *
 * Native: detectSessionInUrl = false because deep links are handled
 *         manually with Linking.addEventListener inside _layout.tsx.
 */
export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
      flowType: 'pkce',
    },
  }
);

/**
 * Wipe any leftover Supabase session state on disk and reset the in-memory
 * client. Used by the global error handler in `_layout.tsx` when Supabase
 * reports the refresh token has gone bad — without this the client keeps
 * trying to refresh and spams the dev console on every render.
 *
 * Safe to call multiple times: signOut on an already-empty session is a
 * no-op. We also explicitly remove the AsyncStorage key prefix Supabase
 * uses (`sb-…-auth-token`) because some older builds left orphaned keys
 * around that the client wouldn't touch on signOut.
 */
export async function clearStaleAuthSession() {
  try {
    await supabase.auth.signOut();
  } catch { /* ignore — we're already in a bad state */ }
  try {
    const keys = await AsyncStorage.getAllKeys();
    const supabaseKeys = keys.filter(
      (k) => k.startsWith('sb-') || k.includes('supabase.auth')
    );
    if (supabaseKeys.length) {
      await AsyncStorage.multiRemove(supabaseKeys);
    }
  } catch { /* ignore */ }
}

/**
 * Optimistic sign-out: navigate the user away FIRST, clear the
 * LOCAL session synchronously, then invalidate the server session
 * in the background.
 *
 * Why the two-phase signOut?
 *   • `supabase.auth.signOut({ scope: 'local' })` only touches our
 *     local storage — it's near-instant and ensures the next
 *     sign-in attempt starts from a clean slate (no stale PKCE
 *     code_verifier, no leftover access token).
 *   • The default `signOut()` ALSO hits Supabase to invalidate the
 *     server-side refresh token, which is a 400-800 ms round-trip
 *     we don't want to block the UI on.
 *
 * Running local first + global in background means the user is
 * routed away immediately, the next sign-in can start without
 * fighting stale local state, and the server eventually gets the
 * invalidate too.
 *
 * Usage:
 *   import { router } from 'expo-router';
 *   signOutAndGo(() => router.replace('/auth/sign-in'));
 */
export function signOutAndGo(navigate: () => void): void {
  // Fire navigation immediately.
  try { navigate(); } catch { /* ignore router errors */ }
  // Clear local state synchronously so the next sign-in / OAuth flow
  // is never racing against leftover storage.
  void supabase.auth.signOut({ scope: 'local' }).catch(() => { /* ignore */ });
  // Background global invalidate — not awaited because the user is
  // already gone from the screen by the time this resolves.
  void supabase.auth.signOut().catch(() => { /* ignore */ });
}

/**
 * True for "the refresh token Supabase has on disk is not usable anymore"
 * errors. Useful for the global handler in _layout.tsx that needs to react
 * to silent token-refresh failures (the user never clicked sign-out; the
 * token just got invalidated server-side).
 */
export function isInvalidRefreshTokenError(err: any) {
  const message = String(err?.message ?? err ?? '').toLowerCase();
  return (
    message.includes('invalid refresh token') ||
    message.includes('refresh token not found') ||
    message.includes('refresh_token_not_found') ||
    message.includes('refresh token expired')
  );
}
