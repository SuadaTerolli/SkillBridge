/**
 * Shared post-sign-in routing.
 *
 * Used by:
 *   • app/_layout.tsx — fires from the global `SIGNED_IN` listener
 *     for email/password sign-in (and as a safety net for OAuth).
 *   • app/auth/callback.tsx — fires explicitly after the OAuth code
 *     exchange so the user is routed deterministically, without
 *     waiting on `SIGNED_IN` to make it through the global listener.
 *
 * Both call sites share `handledRef` to avoid double-routing if both
 * paths fire for the same sign-in.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { apiFetch } from './api';
import { supabase } from './supabase';
import { uploadPendingFiles } from './uploads';

/**
 * Module-level "I've already handled this sign-in" guard.
 *
 * SIGNED_IN events can fire from multiple sources for a single user
 * action — the email/password sign-in form awaits a result AND the
 * onAuthStateChange listener in _layout.tsx fires on the same
 * session creation, and on native the deep-link handler can fire on
 * top of that. All three paths previously each kept their own
 * `useRef(false)` guard, so the FIRST one to win the race would set
 * its local ref and the others wouldn't know.
 *
 * Hoisting the guard to module scope means: whichever path calls
 * routeAfterSignIn first wins; the others see `handled=true` and
 * no-op. The guard auto-resets on SIGNED_OUT so the next sign-in
 * starts from a clean slate (see resetSignInGuard, called by the
 * SIGNED_OUT branch of the auth listener and by sign-out helpers).
 */
export const handled: { current: boolean } = { current: false };

export function resetSignInGuard() {
  handled.current = false;
}

/**
 * Pull the current user's profile from the backend and navigate to
 * the correct landing page. Used after every successful sign-in.
 */
export async function routeAfterSignIn(
  token: string,
  handledRef: { current: boolean } = handled,
  /** When true, navigate to '/' instead of '/auth/sign-in' on
   *  failure. Used by the OAuth callback path so a stuck flow
   *  drops the user on the welcome screen, never on the diagnostic
   *  "didn't complete" page that we removed. */
  failureRedirectsToWelcome: boolean = false,
): Promise<void> {
  if (handledRef.current) return;
  handledRef.current = true;

  try {
    // Retry /api/auth/me with generous backoff. The old config was 3
    // attempts at 80 + 160 ms = 240 ms total wait — way too tight for
    // a cold Spring Boot backend, where the first JWT-validated
    // request can take 1-3 seconds while the security filter chain
    // warms up. That timeout is what produced the user's
    // "first try doesn't enter, second time yes" symptom: the first
    // sign-in won the Supabase auth round but lost the /api/auth/me
    // race, so the catch block silently bounced the user back to
    // /auth/sign-in. By the time they clicked again, Spring was hot.
    //
    // New schedule: 6 attempts with exponential backoff starting at
    // 250 ms (250, 500, 1000, 2000, 4000 = ~7.75 s headroom before
    // we surface the error to the user). Auth failures (401/403)
    // still bail immediately because retrying a bad token can only
    // fail the same way.
    let me: any = null;
    let lastErr: unknown = null;
    const MAX_ATTEMPTS = 6;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        me = await apiFetch('/api/auth/me', {}, token);
        break;
      } catch (e) {
        lastErr = e;
        const msg = String((e as any)?.message ?? '').toLowerCase();
        const isAuthFailure = msg.includes('401') || msg.includes('403')
          || msg.includes('unauthorized') || msg.includes('forbidden');
        if (isAuthFailure) break;
        if (attempt < MAX_ATTEMPTS - 1) {
          await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt)));
        }
      }
    }
    if (!me) throw lastErr ?? new Error('Could not load profile.');

    if (me.userType) {
      // Post-signup file handoff. The signup form drops the user's
      // student card / CV / logo into AsyncStorage as base64 because
      // there's no authenticated session when the form is submitted.
      // Now that the user has actually signed in, those files can be
      // uploaded to Supabase Storage and the resulting URLs pushed
      // back onto the profile — otherwise studentCardUrl stayed null
      // forever and admins had nothing to review. Failures are
      // swallowed so the user still lands on the right page; they
      // can always re-upload from edit-profile later.
      await uploadPendingFilesIfAny(me).catch((e) =>
        console.warn('Pending file handoff failed:', e),
      );
      route(me);
      void AsyncStorage.removeItem('pendingRegistration').catch(() => {});
      return;
    }

    // No profile yet — most common case is a fresh Google sign-in.
    await AsyncStorage.removeItem('pendingRegistration');
    safeReplace('/auth/sign-up');
  } catch (err) {
    console.error('routeAfterSignIn error:', err);
    handledRef.current = false;
    safeReplace(failureRedirectsToWelcome ? ('/' as any) : '/auth/sign-in');
  }
}

/**
 * Read `pendingRegistration` from AsyncStorage and, if present AND
 * the email matches the now-signed-in user, upload every pending file
 * to Supabase Storage and PATCH the user's profile with the resulting
 * URLs. No-op when there's nothing pending or the user signed in to
 * an account that wasn't created in this browser.
 *
 * Why this lives here and not at submit time: at signup-form-submit
 * time there is no Supabase auth session yet (the user hasn't even
 * confirmed their email), so we can't authenticate against Storage.
 * The earliest the upload can succeed is the first SIGNED_IN event —
 * which is exactly when this routine runs.
 */
async function uploadPendingFilesIfAny(me: any): Promise<void> {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem('pendingRegistration');
  } catch {
    return;
  }
  if (!raw) return;
  let pending: any = null;
  try {
    pending = JSON.parse(raw);
  } catch {
    return;
  }
  // Only run for the freshly-signed-up user — protects against a
  // stale pendingRegistration left behind on a shared browser.
  const expectedEmail = String(pending?.email ?? '').toLowerCase();
  const actualEmail = String(me?.email ?? '').toLowerCase();
  if (expectedEmail && actualEmail && expectedEmail !== actualEmail) return;
  if (!pending?.pendingFiles || pending.pendingFiles.length === 0) return;

  // We need the Supabase user id (NOT the backend's `me.id`) for the
  // Storage bucket path policy. getSession() returns the active
  // session, which by definition exists when we're inside this
  // routine.
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return;

  const urls = await uploadPendingFiles(userId, pending);
  if (Object.keys(urls).length === 0) return;

  // PATCH the right "me" endpoint based on the user type so the
  // URLs land on the right record. Each user type has its own
  // PUT /me — we send only the URL fields that came back from
  // upload so we don't trample anything else.
  const path =
    me.userType === 'STUDENT' ? '/api/students/me'
    : me.userType === 'BUSINESS' ? '/api/businesses/me'
    : me.userType === 'OTHER_USER' ? '/api/other-users/me'
    : null;
  if (!path) return;

  const token = session.access_token;
  try {
    await apiFetch(path, {
      method: 'PUT',
      body: JSON.stringify(urls),
    }, token);
  } catch (e) {
    console.warn('Could not push uploaded URLs to', path, e);
  }
}

/**
 * Defer router.replace until after the current render tick. Fixes the
 * "Attempted to navigate before mounting the Root Layout component"
 * error that fires when Supabase's onAuthStateChange listener triggers
 * routeAfterSignIn DURING a route transition (most commonly: after
 * paypal/skip-payment confirms the signup, the new auth session
 * SIGNED_IN event fires while payment-processing is mid-redirect to
 * /account-created; the navigator briefly isn't ready and Expo Router
 * throws). setTimeout(0) is the smallest possible delay that guarantees
 * the in-flight render/mount cycle has finished. The try/catch is
 * belt-and-braces — if Expo Router still rejects, we log instead of
 * crashing the auth handler.
 */
function safeReplace(target: any) {
  setTimeout(() => {
    try {
      router.replace(target);
    } catch (e) {
      console.warn('[authRoute] navigation deferred and still failed:', e);
    }
  }, 0);
}

/** Choose the right landing route for a user payload from /api/auth/me. */
function route(me: any) {
  // Pending student waiting on admin approval.
  if (me.userType === 'STUDENT' && (me.approvalStatus === 'PENDING' || me.pending)) {
    safeReplace('/email/account-pending-approval');
    return;
  }
  // Pending business / other_user waiting on payment.
  if ((me.userType === 'BUSINESS' || me.userType === 'OTHER_USER') && me.isActive === false) {
    safeReplace({
      pathname: '/choose-plan',
      params: { type: me.userType === 'BUSINESS' ? 'business' : 'user' },
    });
    return;
  }
  if (me.isActive === false && me.userType !== 'ADMIN') {
    safeReplace('/email/account-not-approved');
    return;
  }
  if (me.userType === 'STUDENT') {
    safeReplace('/student/jobs/home' as any);
    return;
  }
  if (me.userType === 'OTHER_USER') {
    safeReplace('/other-user/jobs/home' as any);
    return;
  }
  if (me.userType === 'BUSINESS') {
    safeReplace('/business/jobs' as any);
    return;
  }
  if (me.userType === 'ADMIN') {
    safeReplace('/admin' as any);
    return;
  }
  safeReplace('/auth/sign-in');
}
