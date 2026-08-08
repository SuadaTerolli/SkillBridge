/**
 * useEmailTaken — debounced inline email-availability probe.
 *
 * Fires as soon as the user has typed something that looks like a
 * valid email, with a short debounce so we don't hammer the backend on
 * every keystroke. The backend now does the duplicate check in ONE
 * native SQL round-trip (~70 ms over the Frankfurt Supabase pooler),
 * so the total perceived time is roughly: debounce + ~100 ms.
 *
 * Returns:
 *   • `taken`    — true when the backend says the email is already
 *                  attached to a finalized account.
 *   • `available`— true when the backend has confirmed the email is
 *                  free (used to render the green ✓ "Available" badge).
 *   • `checking` — true while a probe is in flight (used to show a
 *                  small spinner under the email field).
 */
import { useEffect, useRef, useState } from 'react';
import { checkEmailExists } from './api';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function useEmailTaken(email: string, delayMs: number = 250) {
  const [taken, setTaken] = useState(false);
  const [available, setAvailable] = useState(false);
  const [checking, setChecking] = useState(false);
  // Bumped per call so a stale resolve can't overwrite a newer one.
  const tokenRef = useRef(0);

  useEffect(() => {
    const trimmed = (email ?? '').trim().toLowerCase();
    // Reset every state on edit — the previous result is stale the
    // moment the email string changes.
    setTaken(false);
    setAvailable(false);

    if (!trimmed || !EMAIL_RE.test(trimmed)) {
      setChecking(false);
      return;
    }

    setChecking(true);
    const myToken = ++tokenRef.current;
    const handle = setTimeout(async () => {
      const { exists } = await checkEmailExists(trimmed);
      // Stale guard — if the user typed something else while we
      // were waiting, ignore this result.
      if (tokenRef.current !== myToken) return;
      setChecking(false);
      setTaken(exists);
      setAvailable(!exists);
    }, delayMs);

    return () => clearTimeout(handle);
  }, [email, delayMs]);

  return { taken, available, checking };
}
