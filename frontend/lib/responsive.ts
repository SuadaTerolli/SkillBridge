/**
 * Centralised responsive-layout helpers.
 *
 * The app was originally written with two parallel layouts gated on
 * `Platform.OS === 'web'`: a desktop split-pane on web, and a stacked
 * mobile layout on native. That broke the moment someone opened the
 * deploy URL on a phone browser — `Platform.OS` is still `"web"` in
 * a mobile browser, so they got the desktop layout squeezed into a
 * 390-px viewport.
 *
 * The fix is to decide layouts by VIEWPORT WIDTH instead of platform:
 *   • Wide viewport (>= LARGE_BREAKPOINT)  → desktop split-pane layout
 *   • Narrow viewport (<  LARGE_BREAKPOINT) → stacked mobile-style layout
 *
 * The same hook works on native too — the device width is naturally
 * narrow on phones, naturally wide on iPads — so we don't need a
 * separate native check.
 *
 * Keep Platform.OS checks for things that genuinely care about the
 * runtime (file uploads, deep links, localStorage, etc.). Use these
 * width helpers only for LAYOUT choices.
 */
import { Platform, useWindowDimensions } from 'react-native';

/**
 * Threshold (CSS pixels) below which we switch to the mobile-style
 * stacked layout. Picked to be a bit above iPad-portrait (768) so a
 * portrait tablet still gets the mobile layout (the split-pane was
 * designed for laptop-class widths and looks cramped on a tablet).
 * Tweak in one place if the breakpoint needs adjusting later.
 */
export const LARGE_BREAKPOINT = 900;

/**
 * Returns `true` when the current viewport is narrow enough to use
 * the stacked mobile-style layout. Use this in profile / auth / nav
 * code to decide between desktop split-pane and mobile stacks.
 *
 * Re-renders whenever the user resizes the browser window (or
 * rotates the device), so a desktop user shrinking their window
 * past the breakpoint sees the layout flip live — same behaviour
 * as any standard responsive web app.
 */
export function useIsNarrow(): boolean {
  const { width } = useWindowDimensions();
  return width < LARGE_BREAKPOINT;
}

/** Opposite of useIsNarrow — true when the desktop split-pane fits. */
export function useIsWide(): boolean {
  const { width } = useWindowDimensions();
  return width >= LARGE_BREAKPOINT;
}

/**
 * Drop-in replacement for the module-scope `const isWeb = Platform.OS
 * === 'web'` pattern used in dozens of pages. Returns true ONLY when:
 *   • the runtime is actually a browser (Platform.OS === 'web'), AND
 *   • the viewport is wide enough to deserve the desktop layout.
 *
 * Inside each page component, do:
 *   const isWeb = useWebLayout();   // shadows the module-level constant
 *
 * Every existing `isWeb` check in that component's JSX automatically
 * flips to false on narrow web — which means the page renders the
 * same branch the native app uses (the design the user originally
 * built in Expo). The module-level `const isWeb = Platform.OS === 'web'`
 * is kept as-is for StyleSheet.create() blocks (where hooks can't
 * be called); the JSX-level layout switching is what matters.
 *
 * `Platform.OS === 'web'` checks for runtime APIs (window.location,
 * Linking, file pickers, etc.) should NOT be replaced with this —
 * they need to know the actual platform, not the layout flavour.
 */
export function useWebLayout(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= LARGE_BREAKPOINT;
}
