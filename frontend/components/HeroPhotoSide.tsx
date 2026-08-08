/**
 * HeroPhotoSide
 *
 * The shared left-pane treatment for every photo-split auth screen
 * (welcome, sign-in, forgot-password, reset-password, email status,
 * etc.). One source of truth — change this file and every screen
 * picks up the new decoration in lock-step.
 *
 * Composition (back to front):
 *   1. The welcome-bg.png photo, edge-to-edge from the very top of
 *      the pane. No white header above it — the photo IS the top of
 *      the screen.
 *   2. The pink "skillbridge" brand mark overlaid on the photo,
 *      anchored toward the top centre. Sized large so the brand
 *      reads from a desktop monitor.
 *   3. A faint vertical fade along the right edge so the seam where
 *      the photo meets the white content side feels intentional
 *      instead of like a hard cut.
 *
 * The decorative pink circle now lives on the CONTENT side (right
 * pane), not on the photo — the design spec puts it opposite the
 * photo. See `webRightBlob` in each auth screen's stylesheet.
 *
 * Pure React Native primitives — no SVG, no gradient library, so the
 * component costs nothing in bundle size and works identically on
 * web, iOS, and Android. An optional `tagline` prop lets callers (the
 * welcome page) pin a floating pill over the photo bottom for social
 * proof / tagline copy. Omit it on plain auth pages.
 */
import { Image, ImageBackground, StyleSheet, Text, View } from 'react-native';

type Props = {
  /** Optional floating tagline pill anchored to the bottom of the
   *  photo. Renders only if provided — every page that doesn't pass
   *  one (sign-in, forgot-password, email status, etc.) gets the
   *  plain photo. */
  tagline?: string;
};

export default function HeroPhotoSide({ tagline }: Props) {
  return (
    <View style={styles.pane}>
      <ImageBackground
        source={require('../assets/images/welcome-bg.png')}
        style={styles.photo}
        resizeMode="cover"
      >
        {/* Brand mark overlaid on the photo, near the top. Bigger
            than before so the pink "skillbridge" reads clearly on a
            desktop monitor. */}
        <View style={styles.logoOverlay} pointerEvents="none">
          <Image
            source={require('../assets/images/skillbridge-logo-pink.png')}
            style={styles.logo}
            resizeMode="contain"
          />
        </View>

        {/* Right-edge feather — a translucent pink-wash strip that
            softens the seam between the photo and the white card on
            the other side. Without it the cut feels abrupt. */}
        <View style={styles.rightFade} pointerEvents="none" />

        {/* Optional tagline pill — only rendered on screens that
            pass a `tagline` prop. The welcome page uses it for a
            short social-proof line over the photo bottom. */}
        {tagline ? (
          <View style={styles.taglinePill} pointerEvents="none">
            <View style={styles.taglineDot} />
            <Text style={styles.taglineText}>{tagline}</Text>
          </View>
        ) : null}
      </ImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  // The pane itself — flex:1 so it takes exactly half the
  // viewport in the parent's flex row. overflow:hidden so the
  // off-canvas blob doesn't bleed past the pane border.
  pane: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#FFF0F6',
  },
  photo: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  // Pink "skillbridge" mark overlaid on top of the photo. Anchored
  // toward the top with a comfortable inset so the people in the
  // photo are not obscured. Bumped from 220x66 → 340x102 so the
  // brand mark dominates the photo header on desktop monitors.
  logoOverlay: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 340,
    height: 102,
  },
  // Floating tagline pill anchored to the bottom of the photo. Soft
  // white with a pink dot + uppercase brand-pink text. Only used by
  // the welcome page (every other photo-split auth page passes no
  // tagline and gets a clean photo).
  taglinePill: {
    position: 'absolute',
    bottom: 28,
    left: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    // Soft pink-tinted lift so the pill sits visibly over the photo
    // without darkening it.
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  taglineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FF0A6C',
  },
  taglineText: {
    color: '#FF0A6C',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },

  /* ── Right-edge feather ──────────────────────────────────────── */
  rightFade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 60,
    backgroundColor: 'rgba(255,247,251,0.40)',
  },
});
