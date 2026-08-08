import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  ScrollView,
  Dimensions,
} from 'react-native';
import { signInWithGoogle } from '../lib/googleSignIn';
import { warmUpBackend, warmUpSupabase } from '../lib/api';
import { supabase } from '../lib/supabase';
import HeroPhotoSide from '../components/HeroPhotoSide';
import MobileAuthHero, { mobileAuthCardStyle } from '../components/MobileAuthHero';
import { prettyAlert } from '../components/PrettyAlert';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function WelcomeScreen() {
  const { width } = useWindowDimensions();
  // Local loading state so the Google button immediately shows a
  // spinner the moment the user clicks. Without this the button sat
  // visually idle during the supabase.auth.signInWithOAuth network
  // round-trip + Google's own redirect, which is what the user
  // reported as "Continue with Google was very slow this time".
  const [googleLoading, setGoogleLoading] = useState(false);

  // Pre-warm the backend the moment the welcome page mounts. Wrapped
  // in setTimeout(0) so it runs AFTER first paint instead of
  // competing with the welcome-page render. Previously a synchronous
  // call in the effect could push the backend's CORS preflight ahead
  // of the React commit on web cold-cache loads, which is what made
  // the page "stay white" for a beat. The fetch is fire-and-forget
  // anyway, so deferring one tick costs nothing.
  useEffect(() => {
    // Pre-warm BOTH the backend AND Supabase's auth host. The
    // backend warm avoids cold CORS preflight on the first
    // /api/auth/me after sign-in; the Supabase warm hydrates
    // DNS + TLS to *.supabase.co so the OAuth /authorize call
    // that fires the moment the user clicks "Continue with
    // Google" doesn't have to negotiate from scratch
    // (saves ~200-600 ms of perceived click-to-Google time).
    const t = setTimeout(() => {
      warmUpBackend();
      warmUpSupabase();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Google OAuth — same on web and native via lib/googleSignIn. The
  // SIGNED_IN listener in app/_layout.tsx then calls /api/auth/me and
  // navigates the user to the right place.
  const handleGoogleSignIn = async () => {
    if (googleLoading) return; // guard against double-clicks
    setGoogleLoading(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        // Branded pink popup — replaces the OS-native white alert
        // that used to surface here on web (and the bare
        // Alert.alert on native).
        await prettyAlert({
          title: 'Sign in failed',
          message: error,
          kind: 'error',
        });
        // Only reset on error — on success the browser is navigating
        // away to Google and this component is about to unmount.
        setGoogleLoading(false);
      }
    } catch (err: any) {
      setGoogleLoading(false);
      await prettyAlert({
        title: 'Sign in failed',
        message: err?.message || 'Sign in failed.',
        kind: 'error',
      });
    }
  };

  // ─── WEB ───
  if (isWeb) {
    // On a wide desktop -> 50/50 split. Below 900px -> single column with the
    // photo on top.
    const wide = width >= 900;
    // Widen the right-side card on desktop so it fills the white pane
    // properly. Previously it was capped at 460px which left lots of
    // empty space on a 1440px monitor. The cap now scales up to 580.
    const cardW = wide
      ? Math.min(Math.max(width * 0.42, 420), 580)
      : Math.min(width * 0.92, 420);

    // On wide desktop: split-pane like /auth/sign-in. No ScrollView so the
    // photo on the left fills the full viewport height — wrapping in a
    // ScrollView previously collapsed the row height and produced a black
    // strip below the photo. On a narrow window we fall back to a stacked
    // layout (photo on top, card below) which DOES scroll.
    if (wide) {
      // Use the SAME structure as /auth/sign-in: a plain View at the top
      // (no SafeAreaView, which can introduce a bottom inset that produces
      // the thin strip below the photo), webPage as a row with flex:1, and
      // ImageBackground filling the left pane fully.
      return (
        <View style={styles.webRoot}>
          <View style={[styles.webPage, { flexDirection: 'row' }]}>
            {/* Shared photo pane — blob + dot grid + edge feather
                live in HeroPhotoSide so the decoration matches every
                other auth screen exactly. */}
            {/* Welcome-only tagline pill floats over the photo bottom
                — every other photo-split auth page (sign-in, forgot,
                etc.) passes no tagline and gets a clean photo. */}
            <HeroPhotoSide tagline="Where talent meets opportunity" />

            <View style={styles.webRight}>
              <View style={[styles.webCard, { width: cardW }]}>
                {/* Logo dropped from the card — it now lives at the
                    top of the photo pane (see HeroPhotoSide), so
                    repeating it on the right looked redundant. The
                    eyebrow chip opens the card instead. */}
                <View style={styles.webEyebrow}>
                  <View style={styles.webEyebrowDot} />
                  <Text style={styles.webEyebrowText}>Welcome to SkillBridge</Text>
                </View>

                <Text style={styles.webTitle}>
                  Connect with people who{'\n'}
                  match your{' '}
                  <Text style={styles.webTitleAccent}>skills</Text>.
                </Text>
                <Text style={styles.webSubtitle}>
                  Where students, freelancers, and businesses meet for
                  internships and small jobs. Build your profile, get
                  discovered, and grow.
                </Text>

                {/* Three quick-feature pills — eye-catching, free of
                    extra assets (Ionicons are already in the bundle),
                    and reinforce what the app does at a glance. Sits
                    between the subtitle and the auth buttons. */}
                <View style={styles.webFeatureRow}>
                  <View style={styles.webFeaturePill}>
                    <View style={styles.webFeatureIconBox}>
                      <Ionicons name="briefcase-outline" size={14} color="#FF0A6C" />
                    </View>
                    <Text style={styles.webFeatureText}>Real jobs</Text>
                  </View>
                  <View style={styles.webFeaturePill}>
                    <View style={styles.webFeatureIconBox}>
                      <Ionicons name="sparkles-outline" size={14} color="#FF0A6C" />
                    </View>
                    <Text style={styles.webFeatureText}>AI matches</Text>
                  </View>
                  <View style={styles.webFeaturePill}>
                    <View style={styles.webFeatureIconBox}>
                      <Ionicons name="shield-checkmark-outline" size={14} color="#FF0A6C" />
                    </View>
                    <Text style={styles.webFeatureText}>Verified users</Text>
                  </View>
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.webGoogleButton,
                    (pressed || googleLoading) && styles.pressed,
                  ]}
                  onPress={handleGoogleSignIn}
                  disabled={googleLoading}
                >
                  {googleLoading ? (
                    <ActivityIndicator size="small" color="#FF0A6C" />
                  ) : (
                    <Image
                      source={require('../assets/images/google-logo.png')}
                      style={styles.googleLogo}
                      resizeMode="contain"
                    />
                  )}
                  <Text style={styles.webGoogleText}>
                    {googleLoading ? 'Connecting…' : 'Continue with Google'}
                  </Text>
                </Pressable>

                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>or</Text>
                  <View style={styles.dividerLine} />
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.webPrimaryButton,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.push('/auth/sign-up')}
                >
                  <Text style={styles.webButtonText}>Sign Up</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.webSecondaryButton,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.push('/auth/sign-in')}
                >
                  <Text style={styles.webSecondaryText}>Sign In</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.webGuestButton,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.push('/guest' as any)}
                >
                  <Text style={styles.webGuestText}>Continue as Guest</Text>
                </Pressable>

                <Text style={styles.webTermsText}>
                  By signing in, you agree to the{' '}
                  <Text style={styles.link} onPress={() => router.push('/terms')}>
                    Terms of Service
                  </Text>
                </Text>
              </View>
            </View>
          </View>
        </View>
      );
    }

    // Narrow web (window < 900 px) — reuse the same MobileAuthHero
    // + mobileAuthCardStyle pair the native-mobile branch uses, so
    // shrunken-laptop and phone-browser users see EXACTLY the same
    // photo-on-top + rounded-card-tucked-under treatment that the
    // app shows on a real phone. Previously this branch built an
    // inline 280/380 px banner, which was readable but visually
    // diverged from native — the user asked for cross-platform
    // unity. The wide-web `if (wide)` branch above is untouched.
    return (
      <View style={styles.webRoot}>
        <ScrollView
          style={styles.webScroll}
          contentContainerStyle={styles.webScrollInner}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.webPage, { flexDirection: 'column', height: 'auto' as any }]}>
            <MobileAuthHero />

            <View style={[styles.narrowWebCardWrap]}>
              <View style={styles.narrowWebCard}>
                {/* Content (eyebrow chip + headline + feature pills +
                    auth buttons) is identical to before — only the
                    surrounding photo + card chrome moved to the
                    shared MobileAuthHero / mobileAuthCardStyle. */}
                {/* Pink eyebrow chip — same one the wide layout shows
                    above the headline. Keeps the narrow-web card
                    feeling intentional, not like a stripped fallback. */}
                <View style={styles.webEyebrow}>
                  <View style={styles.webEyebrowDot} />
                  <Text style={styles.webEyebrowText}>Welcome to SkillBridge</Text>
                </View>

                <Text style={[styles.webTitle, styles.webTitleNarrow]}>
                  Connect with people who{'\n'}
                  match your{' '}
                  <Text style={styles.webTitleAccent}>skills</Text>.
                </Text>
                <Text style={styles.webSubtitle}>
                  Where students, freelancers, and businesses meet for
                  internships and small jobs. Build your profile, get
                  discovered, and grow.
                </Text>

                {/* Three feature pills mirroring the wide layout — pure
                    Ionicons (already in the bundle, no extra fetch) so
                    they add zero load cost. */}
                <View style={styles.webFeatureRow}>
                  <View style={styles.webFeaturePill}>
                    <View style={styles.webFeatureIconBox}>
                      <Ionicons name="briefcase-outline" size={14} color="#FF0A6C" />
                    </View>
                    <Text style={styles.webFeatureText}>Real jobs</Text>
                  </View>
                  <View style={styles.webFeaturePill}>
                    <View style={styles.webFeatureIconBox}>
                      <Ionicons name="sparkles-outline" size={14} color="#FF0A6C" />
                    </View>
                    <Text style={styles.webFeatureText}>AI matches</Text>
                  </View>
                  <View style={styles.webFeaturePill}>
                    <View style={styles.webFeatureIconBox}>
                      <Ionicons name="shield-checkmark-outline" size={14} color="#FF0A6C" />
                    </View>
                    <Text style={styles.webFeatureText}>Verified users</Text>
                  </View>
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.webGoogleButton,
                    (pressed || googleLoading) && styles.pressed,
                  ]}
                  onPress={handleGoogleSignIn}
                  disabled={googleLoading}
                >
                  {googleLoading ? (
                    <ActivityIndicator size="small" color="#FF0A6C" />
                  ) : (
                    <Image
                      source={require('../assets/images/google-logo.png')}
                      style={styles.googleLogo}
                      resizeMode="contain"
                    />
                  )}
                  <Text style={styles.webGoogleText}>
                    {googleLoading ? 'Connecting…' : 'Continue with Google'}
                  </Text>
                </Pressable>

                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>or</Text>
                  <View style={styles.dividerLine} />
                </View>

                <Pressable
                  style={({ pressed }) => [styles.webPrimaryButton, pressed && styles.pressed]}
                  onPress={() => router.push('/auth/sign-up')}
                >
                  <Text style={styles.webButtonText}>Sign Up</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.webSecondaryButton, pressed && styles.pressed]}
                  onPress={() => router.push('/auth/sign-in')}
                >
                  <Text style={styles.webSecondaryText}>Sign In</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.webGuestButton, pressed && styles.pressed]}
                  onPress={() => router.push('/guest' as any)}
                >
                  <Text style={styles.webGuestText}>Continue as Guest</Text>
                </Pressable>

                <Text style={styles.webTermsText}>
                  By signing in, you agree to the{' '}
                  <Text style={styles.link} onPress={() => router.push('/terms')}>
                    Terms of Service
                  </Text>
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  // ─── MOBILE ───
  // Photo lives in a dedicated hero block at the top; the content
  // card below scrolls so the form is always reachable. The photo
  // is cover-cropped on a tighter container so the two people sit
  // front-and-center instead of being lost in a full-bleed shot.
  // ─── MOBILE ───
  //
  // New layout per design spec — logo strip on top, BIG welcome-bg
  // photo, white content card with rounded TOP corners tucked under
  // the photo so it visually "pops up" from the bottom. No static
  // rose-pink top bar anymore. The shared MobileAuthHero component
  // handles the logo + photo so every auth screen on a phone reads
  // as the same family.
  return (
    // Plain View (not SafeAreaView) so the welcome-bg photo at the
    // top of the hero bleeds all the way up to the top of the screen
    // behind the status bar — no white strip above. The hero
    // (MobileAuthHero) handles its own safe-area inset so the logo
    // overlay still clears the status bar.
    <View style={styles.mobileRoot}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.mobileScroll}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <MobileAuthHero />

        <View style={styles.mobileCard}>
          {/* Pink eyebrow chip — same family as the web headline,
              centred to match the target design. */}
          <View style={styles.mobileEyebrow}>
            <View style={styles.mobileEyebrowDot} />
            <Text style={styles.mobileEyebrowText}>Welcome to SkillBridge</Text>
          </View>

          <Text style={styles.mobileTitle}>
            Connect with people who match your{' '}
            <Text style={styles.mobileTitleAccent}>skills</Text>.
          </Text>
          <Text style={styles.mobileSubtitle}>
            Where students, freelancers and businesses meet for internships
            and small jobs. Build your profile, get discovered, and grow.
          </Text>

          <Pressable
            style={({ pressed }) => [
              styles.mobileGoogleButton,
              (pressed || googleLoading) && styles.pressed,
            ]}
            onPress={handleGoogleSignIn}
            disabled={googleLoading}
          >
            {googleLoading ? (
              <ActivityIndicator size="small" color="#FF0A6C" />
            ) : (
              <Image
                source={require('../assets/images/google-logo.png')}
                style={styles.googleLogo}
                resizeMode="contain"
              />
            )}
            <Text style={styles.mobileGoogleText}>
              {googleLoading ? 'Connecting…' : 'Continue with Google'}
            </Text>
          </Pressable>

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.mobilePrimaryButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.push('/auth/sign-up')}
          >
            <Text style={styles.mobileButtonText}>Sign Up</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.mobileSecondaryButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.push('/auth/sign-in')}
          >
            <Text style={styles.mobileSecondaryText}>Sign In</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.mobileGuestButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.push('/guest' as any)}
          >
            <Text style={styles.mobileGuestText}>Continue as Guest</Text>
          </Pressable>

          <Text style={styles.mobileTermsText}>
            By signing in, you agree to the{' '}
            <Text style={styles.link} onPress={() => router.push('/terms')}>
              Terms of Service
            </Text>
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  link: { color: PINK, textDecorationLine: 'underline' },

  /* shared */
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 6,
    marginBottom: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5E7EB',
  },
  dividerText: {
    fontSize: 11,
    color: '#9CA3AF',
    fontFamily: FONT,
    marginHorizontal: 12,
  },

  /* ─── WEB ─── */
  // Backgrounds switched from white → pink wash (#FFF7FB) to match
  // the HTML body's pre-styled colour. The previous white was
  // painting over the body's pink the moment React mounted and
  // BEFORE the inner photo/card layout had laid itself out, which
  // showed as the "white eternity" the user reported on cold loads.
  // The visible split-pane layout (photo on the left, card on the
  // right) draws OVER this root, so the only place this colour
  // shows is the tiny gap between mount and first content paint —
  // pink there = no jarring white flash.
  webRoot: { flex: 1, backgroundColor: '#FFF7FB' },
  webScroll: { flex: 1, backgroundColor: '#FFF7FB' },
  webScrollInner: { minHeight: '100%' as any, flexGrow: 1 },
  webPage: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  webLeft: {
    flex: 1,
    overflow: 'hidden',
    // Same pink-tinted backdrop as /auth/sign-in's webLeft so any gap before
    // the photo loads matches the sign-in page rather than showing a black
    // strip.
    backgroundColor: '#FFF0F6',
    position: 'relative',
  },
  // Fills the entire left pane (matches sign-in's webImage style).
  photoFill: { width: '100%', height: '100%' },
  // Soft pink tint instead of the previous purple-black wash so
  // the photo carries the brand colour through the banner on
  // narrow-web screens. Same approach as mobilePhotoOverlay.
  webPhotoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255, 10, 108, 0.06)',
  },
  // Soft pink wash on the content side so the white card pops
  // against a coloured backdrop instead of disappearing into a
  // flat white pane. Matches AuthLayout / sign-in.
  webRight: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFF7FB',
    paddingVertical: 40,
    paddingHorizontal: 50,
    position: 'relative',
    overflow: 'hidden',
  },
  webRightNarrow: { paddingVertical: 28 },
  // Narrow-web pair — wraps the form card so it sits below the
  // MobileAuthHero photo with the same rounded-corner / negative-
  // marginTop tuck-under treatment the native-mobile branch uses
  // via mobileAuthCardStyle. Wrapper centres horizontally + adds
  // bottom breathing room; the inner card pulls its actual chrome
  // (radius, padding, shadow, negative top margin) from the shared
  // mobileAuthCardStyle so this card visually matches every other
  // welcome-bg page on narrow-web.
  narrowWebCardWrap: {
    width: '100%',
    paddingHorizontal: 14,
    paddingBottom: 28,
    alignItems: 'stretch',
  },
  narrowWebCard: {
    ...mobileAuthCardStyle,
    // mobileAuthCardStyle uses marginHorizontal:14 — wrapper above
    // already supplies that, so zero out here to avoid double-margin.
    marginHorizontal: 0,
    // Cap width on tablet-sized windows so the card doesn't sprawl
    // edge-to-edge at 800 px (it still fills small phones thanks to
    // alignSelf:'stretch' on the wrapper).
    maxWidth: 580,
    alignSelf: 'center',
    width: '100%',
  },
  // Pink "skillbridge" mark overlaid on top of the photo (narrow web).
  narrowWebLogoOverlay: {
    position: 'absolute',
    top: 24,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  narrowWebLogo: {
    width: 260,
    height: 76,
  },
  // Rounded shadow card around the buttons on the right, mirroring the
  // sign-in form's `webCard`. Pink contour + pink-tinted shadow so the
  // whole auth flow (welcome / sign-in / forgot / register) shares the
  // exact same container chrome.
  webCard: {
    width: '100%',
    maxWidth: 580,
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    paddingHorizontal: 44,
    paddingVertical: 48,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  webLogoImage: { width: 160, height: 60, alignSelf: 'center', marginBottom: 16 },
  // Pink eyebrow chip — small pill above the headline. Matches the
  // pattern used elsewhere in the app (business search header,
  // student jobs page).
  webEyebrow: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    marginBottom: 16,
  },
  webEyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: PINK,
  },
  webEyebrowText: {
    color: PINK,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontFamily: FONT,
  },
  // Bumped headline — was 28/34, now 34/40. Bigger feels like a
  // proper landing hero on a desktop monitor, especially now that
  // the logo's gone from inside the card (the eyebrow chip → big
  // headline cascade is the page's top focal point).
  webTitle: {
    fontSize: 34,
    lineHeight: 40,
    fontFamily: FONT,
    color: '#100525',
    marginBottom: 10,
    textAlign: 'center',
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  // The brand-pink accent word inside the headline — same trick as
  // every modern SaaS hero. Pulls the eye to the value prop.
  webTitleAccent: {
    color: PINK,
  },
  // Narrow-web only — shrinks the headline so it doesn't shout on a
  // < 900 px viewport. Sits ON TOP of webTitle (style array) so the
  // wide layout stays exactly as it was.
  webTitleNarrow: {
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.1,
    marginBottom: 8,
  },
  webSubtitle: {
    fontSize: 14,
    lineHeight: 21,
    fontFamily: FONT,
    color: '#6B7280',
    marginBottom: 20,
    textAlign: 'center',
    fontWeight: '600',
  },

  // Three quick-feature pills between the subtitle and the auth
  // buttons — show users what they get without making them scroll.
  // CSS-only (Ionicons are already in the bundle so no extra fetch).
  webFeatureRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 22,
  },
  webFeaturePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFF7FB',
    borderWidth: 1,
    borderColor: '#FFE9F2',
  },
  webFeatureIconBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  webFeatureText: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#100525',
    letterSpacing: 0.2,
    fontFamily: FONT,
  },
  webGoogleButton: {
    height: 48,
    borderWidth: 1,
    borderColor: '#D7D9E2',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginBottom: 10,
    backgroundColor: '#FFFFFF',
  },
  googleLogo: { width: 18, height: 18, marginRight: 10 },
  webGoogleText: { fontSize: 14, fontFamily: FONT, color: '#374151' },
  webPrimaryButton: {
    height: 48,
    backgroundColor: PINK,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  webButtonText: { color: '#FFFFFF', fontSize: 14, fontFamily: FONT },
  webSecondaryButton: {
    height: 48,
    borderWidth: 1.5,
    borderColor: PINK,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  webSecondaryText: { color: PINK, fontSize: 14, fontFamily: FONT },
  webGuestButton: {
    height: 44,
    backgroundColor: 'transparent',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  webGuestText: {
    color: '#6B7280',
    fontSize: 14,
    fontFamily: FONT,
    textDecorationLine: 'underline',
  },
  webTermsText: {
    textAlign: 'center',
    color: '#8A8A9E',
    fontSize: 11,
    fontFamily: FONT,
    marginTop: 10,
  },

  /* ─── MOBILE ─── */
  // Soft pink page bg so any tiny gap between the photo and the card
  // (e.g. during a bounce) blends into the brand palette.
  mobileRoot: { flex: 1, backgroundColor: '#FFF7FB' },
  // ScrollView content. `flexGrow:1` lets the hero's flex:1 photo
  // grow when content is short. `bounces=false` (set on ScrollView)
  // keeps the design feeling settled.
  mobileScroll: { flexGrow: 1 },

  // White content card with rounded TOP corners that tucks under
  // the photo via the negative marginTop in mobileAuthCardStyle.
  // Filling-width on phone so the buttons reach edge-to-edge.
  mobileCard: {
    ...mobileAuthCardStyle,
  },
  // Centered to mirror the target design's "WELCOME TO SKILLBRIDGE"
  // chip that sits centred above the headline on mobile.
  mobileEyebrow: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    marginBottom: 12,
  },
  mobileEyebrowDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: PINK,
  },
  mobileEyebrowText: {
    color: PINK,
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontFamily: FONT,
  },
  mobileTitleAccent: { color: PINK },
  // Left-aligned headline now that the card has a clear visual
  // hierarchy (eyebrow chip → headline → subtitle → buttons).
  mobileTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: FONT,
    color: '#100525',
    marginBottom: 6,
    textAlign: 'left',
    fontWeight: '900',
  },
  mobileSubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT,
    color: '#6B7280',
    marginBottom: 16,
    textAlign: 'left',
    fontWeight: '600',
  },
  mobileGoogleButton: {
    height: 46,
    borderWidth: 1,
    borderColor: '#D7D9E2',
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginBottom: 10,
    backgroundColor: '#FFFFFF',
  },
  mobileGoogleText: { fontSize: 13, fontFamily: FONT, color: '#374151' },
  mobilePrimaryButton: {
    height: 46,
    backgroundColor: PINK,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  mobileButtonText: { color: '#FFFFFF', fontSize: 14, fontFamily: FONT },
  mobileSecondaryButton: {
    height: 46,
    borderWidth: 1.5,
    borderColor: PINK,
    backgroundColor: '#FFFFFF',
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  mobileSecondaryText: { color: PINK, fontSize: 14, fontFamily: FONT },
  mobileGuestButton: {
    height: 44,
    backgroundColor: 'transparent',
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  mobileGuestText: {
    color: '#6B7280',
    fontSize: 13,
    fontFamily: FONT,
    textDecorationLine: 'underline',
  },
  mobileTermsText: {
    textAlign: 'center',
    color: '#8A8A9E',
    fontSize: 11,
    fontFamily: FONT,
    marginTop: 8,
  },
});
