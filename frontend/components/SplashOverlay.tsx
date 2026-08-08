/**
 * SplashOverlay — the pink "skillbridge" mark and a small slogan,
 * centered on a pink wash, shown briefly on cold launch.
 *
 * Composition:
 *   • Pink page wash background (matches the auth chrome)
 *   • Big pink "skillbridge" logo centered
 *   • A small pink slogan beneath the logo
 *
 * Lifecycle:
 *   The component renders fullscreen on mount, fades out over 260 ms
 *   after `durationMs` (default 2000 ms), then removes itself from
 *   the tree via the parent's gate state. Designed to be mounted at
 *   the top of `app/_layout.tsx` so it covers the welcome page (or
 *   wherever the user lands) for a beat after a cold launch.
 *
 * Web shows the same logo-only splash via `+html.tsx` BEFORE the JS
 * bundle even parses, so on web this React-rendered overlay would
 * play immediately after that and feel like a double-flash. The
 * `<Platform.OS === 'web'>` check returns null on web — the html
 * splash is enough there. Mobile is where this component earns its
 * keep: it shows AFTER the native expo-splash-screen for a beat.
 */
import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
} from 'react-native';

type Props = {
  /** How long the splash stays at full opacity before fading. */
  durationMs?: number;
  /** Fires once the fade-out finishes. Caller flips its own state
   *  to stop rendering this overlay. */
  onFinish?: () => void;
};

export default function SplashOverlay({
  // Long enough to read the brand mark + slogan, short enough that
  // the user isn't waiting on the splash before they can sign in.
  // 1200 ms is the sweet spot between "I saw it" and "what's
  // taking so long".
  durationMs = 1200,
  onFinish,
}: Props) {
  // Web is covered by the +html.tsx splash. Rendering this one too
  // would double the brand flash on web — skip it.
  if (Platform.OS === 'web') return null;

  const opacity = useRef(new Animated.Value(1)).current;
  // Tiny scale-in on the logo so the splash feels less static.
  const scale = useRef(new Animated.Value(0.94)).current;
  // Slogan fades in slightly after the logo settles, so the eye
  // tracks logo → slogan instead of seeing them both pop at once.
  const sloganOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(scale, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(sloganOpacity, {
        toValue: 1,
        duration: 320,
        delay: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    const t = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        onFinish?.();
      });
    }, durationMs);

    return () => clearTimeout(t);
  }, [durationMs, onFinish, opacity, scale, sloganOpacity]);

  return (
    <Animated.View
      pointerEvents={opacity ? 'auto' : 'none'}
      style={[styles.root, { opacity }]}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Image
          source={require('../assets/images/skillbridge-logo-pink.png')}
          style={styles.logo}
          resizeMode="contain"
        />
      </Animated.View>
      <Animated.Text style={[styles.slogan, { opacity: sloganOpacity }]}>
        Where talent meets opportunity
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFF7FB',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    // High z-index so this overlay sits above any Stack screen the
    // router has mounted by the time we render. Expo Router doesn't
    // honour z-index on native, but the absolute fill is sufficient
    // because the overlay is rendered AFTER <Stack /> in the parent.
    zIndex: 99999,
  },
  // Bigger brand mark — 400×128 — so it dominates the cold-launch
  // splash like the user asked. `resizeMode="contain"` keeps it from
  // squishing on the narrowest phones.
  logo: {
    width: 400,
    height: 128,
  },
  slogan: {
    color: '#FF0A6C',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
});
