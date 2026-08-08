// Custom root HTML for the web build. Expo Router picks this up
// automatically (see https://docs.expo.dev/router/reference/static-rendering/#root-html)
// and uses it instead of the default template.
//
// Why we override it:
//   1. Pre-style the body with the pink page wash (#FFF7FB) so the
//      first paint matches the rest of the auth flow — the user
//      never sees a flash of the browser-default white background.
//   2. Preconnect / dns-prefetch to the Spring backend so the first
//      /api/auth/me round-trip after sign-in skips DNS + TCP setup.
//
// What we DON'T do anymore: show a pink/logo splash overlay before
// the React tree mounts. The user explicitly asked for the welcome
// page to open directly without a logo intro on web. The body's
// pre-styled pink background covers the brief moment between HTML
// parse and React mount — no overlay needed and no white flash.
//
// Runs only in Node.js during static rendering — no DOM/browser APIs.

import { ScrollViewStyleReset } from 'expo-router/html';

/**
 * Pull the backend origin from EXPO_PUBLIC_API_URL so the preconnect
 * hints below point at the REAL backend in every environment — local
 * dev, LAN dev, staging, production. Previously this was hardcoded to
 * `http://localhost:8080`, which silently became a no-op preconnect to
 * the user's own machine on every production page load.
 *
 * Runs at static-render time in Node, so `process.env` and `URL` are
 * both available. Falls back to localhost so the dev experience is
 * unchanged when no env var is set.
 */
function getApiOrigin(): string {
  const raw = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!raw) return 'http://localhost:8080';
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}`;
  } catch {
    return raw;
  }
}

export default function Root({ children }: { children: React.ReactNode }) {
  const apiOrigin = getApiOrigin();
  // dns-prefetch needs a //host (no scheme) form; preconnect takes the
  // full origin including scheme so it can do TCP + TLS upfront too.
  const dnsHost = apiOrigin.replace(/^https?:/, '');
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <title>SkillBridge</title>

        {/* Hint the browser that we'll be talking to the backend. Cheap
            but shaves ~50–150 ms off the first API call by warming up
            DNS + TCP + TLS in parallel with the JS bundle download.
            Origin is read from EXPO_PUBLIC_API_URL at build time so the
            hint actually points somewhere useful in production. */}
        <link rel="preconnect" href={apiOrigin} crossOrigin="" />
        <link rel="dns-prefetch" href={dnsHost} />

        {/* Supabase auth + storage live at a different origin — preconnect
            that too so the SIGNED_IN listener's first call doesn't have
            to negotiate TLS to a cold connection. */}
        {process.env.EXPO_PUBLIC_SUPABASE_URL ? (
          <>
            <link
              rel="preconnect"
              href={process.env.EXPO_PUBLIC_SUPABASE_URL}
              crossOrigin=""
            />
            <link
              rel="dns-prefetch"
              href={process.env.EXPO_PUBLIC_SUPABASE_URL.replace(/^https?:/, '')}
            />
          </>
        ) : null}

        {/* Preload the welcome-bg photo so it's in the disk cache by
            the time the welcome page mounts and references it. */}
        <link
          rel="preload"
          as="image"
          href="/assets/assets/images/welcome-bg.png"
        />

        {/* Disable body scrolling so RN ScrollViews behave the way they do
            on native. Removed once we want mobile-web body scroll. */}
        <ScrollViewStyleReset />

        {/* Pre-styled body + tiny inline "Loading…" indicator. The
            pink page wash kicks in the moment the HTML is parsed.
            The loading text gives the user immediate feedback that
            SOMETHING is happening while Metro/the JS bundle finishes
            downloading — the previous fully-blank pink page felt
            slow because there was nothing to look at. We use plain
            CSS text (no logo, per the user's request) and remove
            the node the instant React mounts anything into #root. */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
              html, body {
                margin: 0;
                padding: 0;
                background: #FFF7FB;
              }
              body {
                font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
              }
              #sb-init-hint {
                position: fixed;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                background: #FFF7FB;
                color: #FF0A6C;
                font-weight: 700;
                font-size: 14px;
                letter-spacing: 0.4px;
                z-index: 9998;
                pointer-events: none;
                transition: opacity 120ms ease-out;
              }
              #sb-init-hint.gone { opacity: 0; }
              #sb-init-hint .dot {
                display: inline-block;
                width: 6px;
                height: 6px;
                border-radius: 50%;
                background: #FF0A6C;
                margin-right: 8px;
                animation: sb-pulse 900ms ease-in-out infinite;
              }
              @keyframes sb-pulse {
                0%, 100% { opacity: 0.35; transform: scale(0.85); }
                50%      { opacity: 1;    transform: scale(1.15); }
              }
            `,
          }}
        />
      </head>
      <body>
        {/* Minimal "we're loading" cue — single line, no logo, no
            full-screen brand mark. Sits centred on the pink wash
            while the JS bundle downloads + React mounts. */}
        <div id="sb-init-hint">
          <span className="dot" />
          Loading SkillBridge…
        </div>
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function () {
                var hint = document.getElementById('sb-init-hint');
                if (!hint) return;
                function isMounted() {
                  var root = document.getElementById('root');
                  if (!root || !root.children || root.children.length === 0) return false;
                  var first = root.children[0];
                  return root.children.length > 1
                    || (first && first.children && first.children.length > 0);
                }
                function remove() {
                  if (!hint) return;
                  hint.classList.add('gone');
                  setTimeout(function () {
                    if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
                  }, 140);
                }
                if (isMounted()) return remove();
                var obs = new MutationObserver(function () {
                  if (isMounted()) {
                    try { obs.disconnect(); } catch (e) {}
                    remove();
                  }
                });
                obs.observe(document.body, { childList: true, subtree: true });
                // Hard fallback — never block the page longer than 3s.
                setTimeout(remove, 3000);
              })();
            `,
          }}
        />
      </body>
    </html>
  );
}
