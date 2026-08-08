import { Platform } from 'react-native';
import { supabase } from './supabase';

// Fallback LAN IP, used only if EXPO_PUBLIC_API_URL isn't set in .env.
// The .env at the project root is the source of truth — change the IP
// there. This constant exists so the app still boots if you accidentally
// delete .env or check out a state without it.
export const DEV_IP = '172.20.10.2';

/**
 * Pick the host the backend should be reached at when running on web.
 *
 * The page can be opened in two very different ways:
 *   • From the dev's own laptop → window.location.hostname = "localhost".
 *     The backend is on the same machine, so we just hit localhost too.
 *   • From a phone / another device on the same LAN → window.location.hostname
 *     is the laptop's LAN IP (e.g. 172.20.10.2). The phone CAN'T reach
 *     "localhost" — that loops back to itself. So we have to use the same
 *     hostname the page was loaded from for the API too.
 *
 * Previously API_URL was hardcoded to `http://localhost:8080` on web. That
 * worked from the laptop, but the moment a user clicked the confirmation
 * email link on their phone the page loaded at 172.20.10.2:8081, the
 * frontend then tried to call localhost:8080, and the user saw the
 * "Couldn't reach the backend at http://localhost:8080" error page —
 * because there's no backend at the phone's own localhost.
 */
function pickWebApiHost(): string {
  if (typeof window === 'undefined' || !window.location?.hostname) {
    return 'localhost';
  }
  return window.location.hostname;
}

// EXPO_PUBLIC_API_URL takes precedence on EVERY platform. On a
// production deploy it points to the real backend URL (https://…).
// On LAN dev where the env var isn't set, web falls back to the
// page's own hostname:8080 (the LAN-IP trick for phones browsing
// the dev site), and native falls back to the DEV_IP constant.
const API_URL =
  (process.env.EXPO_PUBLIC_API_URL && process.env.EXPO_PUBLIC_API_URL.trim().length > 0)
    ? process.env.EXPO_PUBLIC_API_URL
    : (Platform.OS === 'web'
        ? `http://${pickWebApiHost()}:8080`
        : `http://${DEV_IP}:8080`);

const WEB_URL =
  (process.env.EXPO_PUBLIC_WEB_URL && process.env.EXPO_PUBLIC_WEB_URL.trim().length > 0)
    ? process.env.EXPO_PUBLIC_WEB_URL
    : (Platform.OS === 'web'
        ? `http://${pickWebApiHost()}:8081`
        : `http://${DEV_IP}:8081`);

export const API_BASE_URL = API_URL;
export const WEB_BASE_URL = WEB_URL;

/**
 * Fire-and-forget pre-warm hit against the backend.
 *
 * Call this on screens the user lands on BEFORE they sign in — the
 * welcome page, the sign-in page — so DNS, TCP, TLS, the CORS
 * preflight cache, and the Spring Boot endpoint cache are all hot
 * by the time the real `/api/auth/me` call fires right after
 * sign-in. That eliminates the cold "Load failed" the user kept
 * seeing on their first sign-in click.
 *
 * Uses `/api/skills` because it's a permitAll endpoint, returns a
 * tiny JSON list, and gets the security filter chain to initialise.
 * The promise is never awaited and any failure is swallowed — this
 * is purely opportunistic.
 */
let warmedUp = false;
export function warmUpBackend(): void {
  if (warmedUp) return;
  warmedUp = true;
  try {
    // No-await fetch — fire and forget. Cache:no-store so we don't
    // accidentally clobber a legitimate cached skills response.
    void fetch(`${API_URL}/api/skills`, { method: 'GET', cache: 'no-store' as any })
      .catch(() => { /* swallow — this is best-effort */ });
  } catch { /* swallow */ }
}

/**
 * Fire-and-forget pre-warm against Supabase's auth host.
 *
 * Why: every Google sign-in click immediately calls
 * supabase.auth.signInWithOAuth, which under the hood hits
 * `${SUPABASE_URL}/auth/v1/authorize?...` to fetch the redirect URL
 * BEFORE navigating the browser to Google. Cold DNS + TLS to
 * `*.supabase.co` adds 200-600 ms to the perceived click → Google
 * page time. Pre-warming on welcome / sign-in mount means the
 * connection is already established by the time the user actually
 * taps "Continue with Google".
 *
 * Uses `/auth/v1/health` which returns a tiny JSON and doesn't
 * require an API key. The request is no-await and any failure is
 * swallowed — this is purely opportunistic latency reduction.
 */
let supabaseWarmedUp = false;
export function warmUpSupabase(): void {
  if (supabaseWarmedUp) return;
  supabaseWarmedUp = true;
  try {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
    if (!url) return;
    void fetch(`${url}/auth/v1/health`, {
      method: 'GET',
      cache: 'no-store' as any,
    }).catch(() => { /* swallow — best-effort */ });
  } catch { /* swallow */ }
}

/**
 * Fetch wrapper that:
 *   • adds Authorization header when a token is supplied
 *   • parses JSON response (or returns raw text for non-JSON responses)
 *   • surfaces useful error messages so the user sees something better than
 *     the browser's "Load failed" / TypeError when the backend isn't reachable
 */
export async function apiFetch(
  path: string,
  options: RequestInit = {},
  token?: string
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...options, headers });
  } catch (err: any) {
    // fetch throws TypeError when the network call fails entirely. The most
    // common reasons are: backend not running, wrong IP/port, CORS preflight
    // rejected, captive portal, etc. We surface a SHORT, user-friendly
    // message — callers that want the full debug story can inspect the
    // original error themselves. Previously this threw a multi-bullet
    // diagnostic string that was meant for developers but ended up
    // appearing verbatim on user-facing screens (the "Couldn't confirm
    // your email" page in particular). New copy stays generic so any
    // screen that surfaces it reads as production UX, not a stack trace.
    throw new Error('We couldn\'t reach our servers. Please check your connection and try again.');
  }

  if (!res.ok) {
    const body = await safeReadBody(res);
    // Try to pull a human-readable error out of a JSON body (Spring's
    // GlobalExceptionHandler returns { message, errors[] }) before falling
    // back to the raw body or the HTTP status line.
    let detail: string | null = null;
    try {
      const parsed = body ? JSON.parse(body) : null;
      detail = parsed?.message
        || parsed?.error
        || (Array.isArray(parsed?.errors)
            ? parsed.errors.map((e: any) => e?.message ?? e).filter(Boolean).join('; ')
            : null);
    } catch {
      detail = body;
    }
    throw new Error(detail || `HTTP ${res.status} ${res.statusText}`);
  }

  // 204 No Content
  if (res.status === 204) return null;

  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    return res.json();
  }
  return res.text();
}

async function safeReadBody(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

/**
 * Returns the Supabase access token for the currently signed-in user, or null.
 *
 * Use this everywhere instead of `localStorage.getItem('skillbridge_token')` —
 * Supabase doesn't store the token under that key. It keeps the session in
 * AsyncStorage on native and in localStorage under a Supabase-specific key on
 * web. The cleanest way to read it is `supabase.auth.getSession()`, which
 * works on both platforms.
 */
export async function getAccessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Convenience wrapper: get the current token and call apiFetch with it.
 * Throws a clear error if the user is not signed in.
 */
export async function authedFetch(path: string, options: RequestInit = {}) {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Not signed in');
  }
  return apiFetch(path, options, token);
}

/**
 * Ask the backend whether an email is already attached to any account
 * (students, businesses, other-users, admins, or Supabase auth).
 *
 * Used by:
 *   • the sign-up forms — to show an inline "this email already has
 *     an account" warning before the user submits.
 *   • the sign-in form — to distinguish "no account" from
 *     "wrong password" so the user gets a "Create one?" prompt.
 *
 * Returns `{ exists: false, userType: null }` for a brand-new email
 * or when anything goes wrong (e.g. the backend is briefly cold).
 * Always treat the result as a HINT — never as the final word, since
 * `/api/signup/start` still has the authoritative 409 check.
 */
export async function checkEmailExists(
  email: string,
): Promise<{ exists: boolean; userType: string | null }> {
  // Bare-minimum duplicate probe. Backend checks the 4 finalized
  // user-type tables (admins / students / businesses / other_users)
  // and nothing else — no pending-signup lookup, no Supabase admin
  // round-trip. That's what made this feel slow before.
  try {
    const trimmed = (email ?? '').trim();
    if (!trimmed) return { exists: false, userType: null };
    const url = `${API_URL}/api/auth/check-email?email=${encodeURIComponent(trimmed)}`;
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) return { exists: false, userType: null };
    const data = await res.json();
    return {
      exists: !!data?.exists,
      userType: data?.userType ?? null,
    };
  } catch {
    return { exists: false, userType: null };
  }
}
