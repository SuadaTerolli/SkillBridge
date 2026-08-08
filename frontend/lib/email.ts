import { Linking, Platform } from 'react-native';

/**
 * Open the user's email client to compose a message to `address`.
 *
 * Why we don't just call `Linking.openURL("mailto:...")` everywhere:
 *   - On a phone (iOS / Android) `mailto:` works fine, the OS hands the URL
 *     to the default Mail app and the user is happy.
 *   - On web (especially when the app is running in a browser without a
 *     desktop mail client configured), `mailto:` does nothing and the user
 *     is frustrated.
 *
 * On web we open Gmail's compose URL in a new tab. The naive call
 * `window.open(url, "_blank")` works in Chrome but is unreliable in
 * Safari + Firefox under react-native-web's deferred event model — the
 * Pressable's onPress fires *after* the synthetic click ends, so the
 * browser's "popup must follow a real user gesture" heuristic blocks the
 * new tab and it never appears (or appears and is immediately closed).
 *
 * The robust cross-browser pattern is to create an anchor element, set
 * target="_blank" + rel="noopener", and dispatch a real click on it. The
 * browser treats that as a same-stack user gesture and the new tab opens
 * (and stays open) every time. Same trick npm modules like "react-tab-open"
 * use under the hood.
 */
export async function openEmail(
  address: string | null | undefined,
  subject?: string,
  body?: string,
) {
  if (!address) return;

  if (Platform.OS === 'web') {
    const params = new URLSearchParams();
    params.set('view', 'cm');
    params.set('fs', '1');
    params.set('to', address);
    if (subject) params.set('su', subject);
    if (body) params.set('body', body);
    const gmailUrl = `https://mail.google.com/mail/?${params.toString()}`;
    if (typeof document !== 'undefined') {
      // Anchor-click trick — popup-blocker friendly. The element only
      // lives long enough to fire the click; we remove it immediately
      // after to avoid leaking DOM nodes.
      const a = document.createElement('a');
      a.href = gmailUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      // Keep it offscreen so it doesn't briefly flash on the page.
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      await Linking.openURL(gmailUrl);
    }
    return;
  }

  let url = `mailto:${address}`;
  const queryParts: string[] = [];
  if (subject) queryParts.push(`subject=${encodeURIComponent(subject)}`);
  if (body) queryParts.push(`body=${encodeURIComponent(body)}`);
  if (queryParts.length) url += `?${queryParts.join('&')}`;
  await Linking.openURL(url);
}
