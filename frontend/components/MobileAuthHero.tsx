/**
 * MobileAuthHero — the shared welcome-bg header used at the top of
 * every mobile auth surface (welcome, sign-in, sign-up, forgot/reset-
 * password, email status pages, payment-processing, account-created).
 *
 * Layout, top → bottom:
 *   1. The welcome-bg.png photo. Pinned at the very top of the screen
 *      (no white strip, no leading gap), bleeding behind the status
 *      bar. The container has an EXPLICIT pixel height computed from
 *      the device's viewport so the cover-crop reliably shows the
 *      two people instead of just the upper walls — `aspectRatio`
 *      proved unreliable on some devices (the parent ScrollView's
 *      auto-height left the prop unresolved, which is what the user
 *      was hitting as "the photo isn't seen at all").
 *   2. The pink "skillbridge" mark overlaid near the top, with a
 *      safe-area inset so it clears the status bar / notch.
 *
 * Web returns null — the wide-canvas layouts there have their own
 * photo split via AuthLayout / HeroPhotoSide.
 */
import {
  Image,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const isWeb = Platform.OS === 'web';

type Props = {
  /** Optional override for the photo's height ratio relative to the
   *  viewport height. Defaults to 0.44 — matches the target design
   *  where the photo takes ~44% of the screen and the white card
   *  takes the rest. Long-content pages (sign-up's role list) pass
   *  a smaller value to leave more room for the card. */
  heightRatio?: number;
};

export default function MobileAuthHero({ heightRatio = 0.44 }: Props) {
  // On WEB we now also render the hero — narrow-web auth pages
  // (welcome / sign-in) use the same photo-on-top + content-card-
  // below treatment as native mobile so the design family is
  // consistent across roles. The wide-web split-pane layout opts
  // out by simply not calling this component (its parent gates on
  // viewport width). useSafeAreaInsets is only available inside a
  // SafeAreaProvider, which native always provides via expo-router
  // but web doesn't — so we read insets ONLY on native and fall
  // back to a tiny constant top offset on web (no notch to clear).
  const { width, height } = useWindowDimensions();
  // Always call the hook unconditionally to satisfy the rules of
  // hooks. On native it returns the real notch/status-bar inset;
  // on web (with or without a SafeAreaProvider ancestor) it
  // resolves to all-zeros — safe to read.
  const insets = useSafeAreaInsets();
  // Clamp the photo height so it always reveals the two people:
  //   • Floor of 280 keeps the photo visible even on the very
  //     shortest viewports.
  //   • Ceiling of (width × 1.1) — slightly taller than wide — stops
  //     the photo from dominating in landscape / iPad-sized phones.
  const photoHeight = Math.round(
    Math.max(280, Math.min(height * heightRatio, width * 1.1)),
  );
  return (
    <View style={[styles.photo, { height: photoHeight }]}>
      <Image
        source={require('@/assets/images/welcome-bg.png')}
        style={styles.photoImage}
        resizeMode="cover"
      />

      {/* Pink "skillbridge" mark overlaid on top of the photo,
          anchored to the upper-LEFT (between the plant and the
          person on the left side of the welcome-bg image). A small
          `top` inset above the status-bar safe area keeps it
          slightly higher up the photo than a centered overlay. On
          web there's no notch so we use a flat 18 px top inset. */}
      <View
        style={[styles.logoOverlay, { top: isWeb ? 18 : insets.top + 6 }]}
        pointerEvents="none"
      >
        <Image
          source={require('@/assets/images/skillbridge-logo-pink.png')}
          style={styles.logo}
          resizeMode="contain"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: {
    width: '100%',
    backgroundColor: '#FFF0F6',
    overflow: 'hidden',
    position: 'relative',
  },
  // Explicit width/height (not absoluteFillObject) so React Native's
  // image layout never has to guess against an unbounded parent.
  photoImage: {
    width: '100%',
    height: '100%',
  },
  // Anchored to the LEFT edge of the photo so the brand mark sits
  // over the plant area at the very left of the welcome-bg image,
  // well clear of the boy on the right. Smaller logo (140×44)
  // means it never reaches across the photo toward him.
  logoOverlay: {
    position: 'absolute',
    left: 4,
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  logo: {
    width: 140,
    height: 44,
  },
});

/**
 * Shared styles for the white content card that sits below the hero.
 * Pages spread these into their own card style block (rather than
 * importing them directly) so each screen can override the inner
 * padding without losing the rounded-corner chrome.
 *
 * Per the user's target design the card is no longer edge-to-edge —
 * it has horizontal margins so the pink page wash shows down both
 * sides, a bottom margin so the wash shows beneath, and ALL FOUR
 * corners are rounded (not just the top).
 */
export const mobileAuthCardStyle = {
  backgroundColor: '#FFFFFF',
  // All four corners rounded so the card reads as a floating panel
  // against the pink page wash, matching the target design.
  borderRadius: 28,
  // Horizontal margin so the pink page background shows down both
  // sides of the card.
  marginHorizontal: 14,
  // Bottom margin so the pink page background shows beneath the
  // card too.
  marginBottom: 18,
  // Negative top margin tucks the card's rounded top under the photo
  // so the transition reads as "card popping up from bottom" instead
  // of "card stacked under photo".
  marginTop: -26,
  paddingHorizontal: 20,
  paddingTop: 20,
  paddingBottom: 18,
  // Soft pink-tinted lift above the photo so the card visually
  // separates from the brighter image.
  shadowColor: '#FF0A6C',
  shadowOpacity: 0.1,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: -4 },
  elevation: 6,
};
