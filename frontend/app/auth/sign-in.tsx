import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
// SafeAreaView is still imported because the web split-pane root
// uses it; the mobile section was switched to a plain View so the
// welcome-bg photo can bleed up to the top of the screen.
import { signInWithGoogle } from '../../lib/googleSignIn';
import { checkEmailExists, warmUpBackend, warmUpSupabase } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { routeAfterSignIn, resetSignInGuard } from '../../lib/authRoute';
import HeroPhotoSide from '../../components/HeroPhotoSide';
import MobileAuthHero, { mobileAuthCardStyle } from '../../components/MobileAuthHero';
import { prettyAlert } from '../../components/PrettyAlert';

const isWeb = Platform.OS === 'web';

// Use the same NexaXBold family as every other page so headings and
// labels line up visually across the whole app (welcome, sign-up,
// profile, admin). Falls back to the system font if NexaXBold hasn't
// loaded yet — the explicit fontWeight values below ensure the labels
// still read as bold under fallback.
const FONT = 'NexaXBold';

export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Viewport width drives the wide-web vs narrow-web split inside
  // the `if (isWeb)` branch below. < 900 px (phone browser / shrunk
  // laptop window) renders the same MobileAuthHero + mobileAuthCardStyle
  // treatment the native-mobile branch uses, so the design matches
  // every other welcome-bg auth page on a narrow viewport.
  const { width: viewportWidth } = useWindowDimensions();

  // Pre-warm the backend as soon as the user lands on this page —
  // DNS, TLS, the CORS preflight cache and Spring Boot are all hot
  // by the time they finish typing email + password and click Sign
  // In, so the post-sign-in /api/auth/me call never has to pay a
  // cold-start tax.
  useEffect(() => {
    warmUpBackend();
    // Hydrate DNS + TLS to *.supabase.co so the Google OAuth flow
    // (which hits Supabase to fetch the authorize URL BEFORE
    // redirecting to Google) doesn't pay a cold connection cost.
    warmUpSupabase();
  }, []);

  // Email/password sign in via Supabase. Once SIGNED_IN fires, the listener in
  // app/_layout.tsx fetches /api/auth/me and routes the user to the right
  // place (student → /student/jobs/home, other-user → /other-user/jobs/home,
  // business / admin / unapproved → wherever they belong).
  const handleSignIn = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      await prettyAlert({
        title: 'Missing details',
        message: 'Enter your email and password to continue.',
        kind: 'warning',
      });
      return;
    }

    // Build the list of email addresses to try.
    //
    // Why try anything other than what the user typed? Older accounts may
    // have been written into auth.users with a `+student` / `+business` /
    // `+other_user` plus-address alias (we used to do that to avoid
    // colliding with a Google login at the same plain email). Newer
    // accounts use the plain email. By trying plain first and aliases on
    // "invalid credentials" we transparently support both, so the user
    // never has to remember which variant their account was created with.
    const aliasVariants = (input: string): string[] => {
      const at = input.indexOf('@');
      if (at <= 0) return [input];
      const local = input.substring(0, at);
      const domain = input.substring(at);
      // Skip aliases if the user already typed one (they contain `+`).
      if (local.includes('+')) return [input];
      return [
        input,
        `${local}+student${domain}`,
        `${local}+other_user${domain}`,
        `${local}+business${domain}`,
      ];
    };

    try {
      setLoading(true);
      let lastError: { message?: string } | null = null;
      let succeeded = false;

      // First, try the plain email — the most common path. If it
      // works, return immediately (one round trip, fast). Only fall
      // through to alias variants on "invalid login credentials";
      // anything else (rate limit, server down, email not confirmed)
      // gets surfaced right away.
      const variants = aliasVariants(trimmedEmail);
      const plain = variants[0];
      const { error: firstError } = await supabase.auth.signInWithPassword({
        email: plain,
        password,
      });
      if (!firstError) {
        succeeded = true;
      } else {
        lastError = firstError;
        const msg = (firstError.message || '').toLowerCase();
        if (msg.includes('invalid login credentials') && variants.length > 1) {
          // Fire the remaining alias variants IN PARALLEL so the
          // total wait is one round-trip instead of N — fixes the
          // "sign-in takes forever and prints supabase errors"
          // feedback. The first variant that returns OK wins; the
          // rest fail silently (Supabase signInWithPassword on an
          // unknown email is a no-op on local state). Promise.all
          // would reject on the first error, so we use a manual
          // race over allSettled.
          const aliasResults = await Promise.allSettled(
            variants.slice(1).map((candidate) =>
              supabase.auth.signInWithPassword({ email: candidate, password }),
            ),
          );
          for (const r of aliasResults) {
            if (
              r.status === 'fulfilled'
              && !(r.value as any).error
            ) {
              succeeded = true;
              break;
            }
            if (r.status === 'fulfilled' && (r.value as any).error) {
              lastError = (r.value as any).error;
            }
          }
        }
      }

      if (succeeded) {
        // Drive the post-signin routing DIRECTLY here instead of
        // waiting for the SIGNED_IN listener in _layout.tsx to fire.
        // The listener used to win this race ~90% of the time, but
        // the user perceived the in-between window (button stopped
        // spinning, page still on /auth/sign-in) as the sign-in
        // being slow. By awaiting routeAfterSignIn here:
        //   • The loading spinner stays on until the dashboard
        //     navigation actually happens — consistent feedback.
        //   • One fewer event-loop hop between "Supabase says OK"
        //     and "router.replace fires".
        //   • The module-level `handled` guard in lib/authRoute.ts
        //     prevents the listener (which still fires) from
        //     re-running the same /api/auth/me + navigation.
        // We DON'T setLoading(false) here on success — letting the
        // navigation away from this screen unmount the component
        // is the visual signal that sign-in is done.
        resetSignInGuard();
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (token) {
          await routeAfterSignIn(token);
        }
        return;
      }

      const msg = (lastError?.message || '').toLowerCase();
      if (msg.includes('email not confirmed')) {
        await prettyAlert({
          title: 'Confirm your email first',
          message:
            "We sent you a confirmation link. Check your inbox (and spam) and click it before signing in.",
          kind: 'warning',
        });
      } else if (msg.includes('invalid login credentials')) {
        // Disambiguate "no account" from "wrong password" — the user
        // repeatedly asked for this because Supabase collapses both
        // into the same error. We ask the backend whether the email
        // exists at all; if not, pop a branded prompt with a direct
        // "Sign up" button so they don't have to type the URL.
        const { exists } = await checkEmailExists(trimmedEmail);
        if (!exists) {
          const goSignUp = await prettyAlert({
            title: "We couldn't find that account",
            message:
              "No SkillBridge account exists for " + trimmedEmail
                + ". Want to create one now?",
            kind: 'info',
            confirm: true,
            okText: 'Sign up',
            cancelText: 'Try again',
          });
          if (goSignUp) router.replace('/auth/sign-up');
          return;
        }
        await prettyAlert({
          title: 'Wrong password',
          message: 'That password doesn\'t match this account. Try again, or tap "Forgot your password?" to reset it.',
          kind: 'error',
        });
      } else {
        await prettyAlert({
          title: 'Sign in failed',
          message: lastError?.message || 'Something went wrong. Try again in a moment.',
          kind: 'error',
        });
      }
    } catch (err: any) {
      await prettyAlert({
        title: 'Sign in failed',
        message: err?.message ?? 'Something went wrong. Try again in a moment.',
        kind: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  // Local spinner state for the Google button so the user gets
  // immediate visual feedback. Previously this handler awaited
  // signInWithGoogle without any state change, so the button sat
  // visually idle for 1-3 seconds while Supabase generated the
  // OAuth URL — making the whole flow feel broken / unresponsive.
  // Mirrors the welcome page's `googleLoading` pattern.
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    if (googleLoading) return; // guard against double-clicks
    setGoogleLoading(true);    // flip BEFORE any await so the spinner shows
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        await prettyAlert({
          title: 'Google sign-in failed',
          message: error,
          kind: 'error',
        });
        // Only clear on error — on success the browser is navigating
        // away to Google and the component is about to unmount.
        setGoogleLoading(false);
      }
    } catch (err: any) {
      setGoogleLoading(false);
      await prettyAlert({
        title: 'Google sign-in failed',
        message: err?.message || 'Sign in failed.',
        kind: 'error',
      });
    }
  };

  if (isWeb) {
    const wideWeb = viewportWidth >= 900;

    // Narrow web (< 900 px) — render the SAME MobileAuthHero +
    // mobileAuthCardStyle treatment the native-mobile branch below
    // uses, so a shrunken-laptop window or phone-browser user sees
    // the photo-on-top + tucked-under card the user asked for. The
    // wide-web split-pane layout (>= 900 px) below is unchanged.
    if (!wideWeb) {
      return (
        <View style={styles.mobileSafe}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.mobilePage}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <MobileAuthHero />

            <View style={styles.mobileCard}>
              <View style={styles.mobileTopRow}>
                <Pressable
                  style={styles.mobileBackChip}
                  onPress={() => router.replace('/')}
                  accessibilityRole="button"
                  accessibilityLabel="Back to start"
                >
                  <Ionicons name="chevron-back" size={14} color="#FF0A6C" />
                  <Text style={styles.backChipText}>Back</Text>
                </Pressable>

                <View style={styles.mobileEyebrow}>
                  <View style={styles.mobileEyebrowDot} />
                  <Text style={styles.mobileEyebrowText}>Sign in</Text>
                </View>
              </View>

              <Text style={styles.mobileTitle}>
                Welcome <Text style={styles.mobileTitleAccent}>back</Text>
              </Text>

              <SignInForm
                email={email}
                password={password}
                loading={loading}
                googleLoading={googleLoading}
                setEmail={setEmail}
                setPassword={setPassword}
                onSignIn={handleSignIn}
                onGoogle={handleGoogleSignIn}
              />
            </View>
          </ScrollView>
        </View>
      );
    }

    return (
      <SafeAreaView style={styles.webSafe}>
        <View style={styles.webPage}>
          {/* Shared photo pane — identical decoration on every auth
              screen via the HeroPhotoSide component. */}
          <HeroPhotoSide />

          <View style={styles.webRight}>
            <View style={styles.webCard}>
              {/* Back to welcome — small pink chip in the top-left of
                  the card so a user who landed here by mistake can get
                  back to the welcome page without retyping the URL. */}
              <Pressable
                style={styles.backChip}
                onPress={() => router.replace('/')}
                accessibilityRole="button"
                accessibilityLabel="Back to start"
              >
                <Ionicons name="chevron-back" size={16} color="#FF0A6C" />
                <Text style={styles.backChipText}>Back to start</Text>
              </Pressable>

              {/* In-card logo dropped — the pink "skillbridge" mark now
                  lives on the welcome-bg photo (see HeroPhotoSide), so
                  repeating it here would be redundant. */}

              {/* Pink eyebrow chip — matches the welcome page so the
                  auth screens read as one family. */}
              <View style={styles.webEyebrow}>
                <View style={styles.webEyebrowDot} />
                <Text style={styles.webEyebrowText}>Sign in</Text>
              </View>

              <Text style={styles.webTitle}>
                Welcome <Text style={styles.webTitleAccent}>back</Text>
              </Text>

              <SignInForm
                email={email}
                password={password}
                loading={loading}
                googleLoading={googleLoading}
                setEmail={setEmail}
                setPassword={setPassword}
                onSignIn={handleSignIn}
                onGoogle={handleGoogleSignIn}
              />
            </View>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // ─── MOBILE ───
  // New layout per design spec — shared MobileAuthHero (logo + photo)
  // at the top, white content card with rounded TOP corners popping
  // up from the bottom. No static rose-pink top bar anymore. The
  // "Back to start" chip is the first element inside the card so the
  // user can always get out, but it lives below the photo now.
  return (
    // Plain View (not SafeAreaView) so the welcome-bg photo at the
    // top bleeds all the way up — matches the welcome / sign-up
    // pages. The hero handles its own safe-area inset internally.
    <View style={styles.mobileSafe}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.mobilePage}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Same photo proportions as every other welcome-bg page
            (unified per the user's "make all photos same size"
            feedback). */}
        <MobileAuthHero />

        <View style={styles.mobileCard}>
          <View style={styles.mobileTopRow}>
            <Pressable
              style={styles.mobileBackChip}
              onPress={() => router.replace('/')}
              accessibilityRole="button"
              accessibilityLabel="Back to start"
            >
              <Ionicons name="chevron-back" size={14} color="#FF0A6C" />
              <Text style={styles.backChipText}>Back</Text>
            </Pressable>

            {/* Pink eyebrow chip — centered chip for the sign-in
                screen so it reads as the page's section title. */}
            <View style={styles.mobileEyebrow}>
              <View style={styles.mobileEyebrowDot} />
              <Text style={styles.mobileEyebrowText}>Sign in</Text>
            </View>
          </View>

          <Text style={styles.mobileTitle}>
            Welcome <Text style={styles.mobileTitleAccent}>back</Text>
          </Text>

          <SignInForm
            email={email}
            password={password}
            loading={loading}
            googleLoading={googleLoading}
            setEmail={setEmail}
            setPassword={setPassword}
            onSignIn={handleSignIn}
            onGoogle={handleGoogleSignIn}
          />
        </View>
      </ScrollView>
    </View>
  );
}

// `showError` was retired in favour of `prettyAlert` — every error
// surface in the sign-in screen now uses the branded modal, which
// (a) doesn't block the JS thread the way window.alert / window.confirm
// did and (b) matches the rest of the app's pink chrome.

function SignInForm({
  email,
  password,
  loading,
  googleLoading,
  setEmail,
  setPassword,
  onSignIn,
  onGoogle,
}: {
  email: string;
  password: string;
  loading: boolean;
  /** Separate from `loading` (email/password submit). Drives the
   *  spinner inside the Google button so the user gets immediate
   *  visual feedback while Supabase builds the OAuth URL — without
   *  this the button sat idle for 1-3 s on click and the whole flow
   *  felt broken. */
  googleLoading: boolean;
  setEmail: (v: string) => void;
  setPassword: (v: string) => void;
  onSignIn: () => void;
  onGoogle: () => void;
}) {
  // Show / hide the password (eye toggle).
  const [showPassword, setShowPassword] = useState(false);
  // Reference the password field so Tab / "next" on the email field can
  // jump straight there.
  const passwordRef = useRef<TextInput>(null);

  return (
    <View style={styles.form}>
      <View style={styles.inputGroup}>
        <Text style={styles.label}>Email</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Enter your email"
          placeholderTextColor="rgba(10,10,10,0.5)"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          style={styles.input}
          returnKeyType="next"
          // Hitting Enter / "next" on the email field jumps to the password
          // field instead of doing nothing — small, but feels much smoother.
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
        />
      </View>

      <View style={styles.inputGroup}>
        <Text style={styles.label}>Password</Text>
        <View style={styles.inputWithIcon}>
          <TextInput
            ref={passwordRef}
            value={password}
            onChangeText={setPassword}
            placeholder="Enter your password"
            placeholderTextColor="rgba(10,10,10,0.5)"
            secureTextEntry={!showPassword}
            editable={!loading}
            style={[styles.input, styles.inputWithIconText]}
            returnKeyType="go"
            // Enter on the password field submits the form — matches the
            // native browser/web expectation that pressing Enter in a login
            // form clicks the primary button.
            onSubmitEditing={onSignIn}
          />
          <Pressable
            style={styles.eyeButton}
            onPress={() => setShowPassword((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
          >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color="#6B7280"
            />
          </Pressable>
        </View>
      </View>

      <Pressable
        style={[styles.signInButton, loading && { opacity: 0.7 }]}
        onPress={onSignIn}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.signInText}>Sign In</Text>
        )}
      </Pressable>

      {/* Google button must stay clickable independent of the
          email/password sign-in's `loading` flag — they're separate
          auth flows. Mirrors the welcome page (app/index.tsx) which
          gates the button on its own `googleLoading` only. The
          previous `loading || googleLoading` coupling meant that if
          email sign-in ever ended with `loading=true` (e.g. an
          in-flight checkEmailExists fetch on a slow network, or a
          stuck alert dismissal) the Google button silently became
          un-tappable — which is exactly the user-reported "works on
          the welcome page but not from /auth/sign-in" symptom. */}
      <Pressable
        style={[
          styles.googleButton,
          googleLoading && { opacity: 0.7 },
        ]}
        onPress={onGoogle}
        disabled={googleLoading}
      >
        {googleLoading ? (
          <ActivityIndicator size="small" color="#FF0A6C" />
        ) : (
          <Image
            source={require('@/assets/images/google-logo.png')}
            style={styles.googleLogo}
            resizeMode="contain"
          />
        )}
        <Text style={styles.googleText}>
          {googleLoading ? 'Connecting…' : 'Continue with Google'}
        </Text>
      </Pressable>

      <Pressable onPress={() => router.push('/auth/forgot-password')} disabled={loading}>
        <Text style={styles.forgotText}>Forgot your password?</Text>
      </Pressable>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Don&apos;t have an account? </Text>
        <Pressable onPress={() => router.push('/auth/sign-up')} disabled={loading}>
          <Text style={styles.signUpText}>Sign Up</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // "Back to start" chip — small pink pill with a chevron. Used on both
  // the web card (top-left, above the logo) and the mobile page (top-
  // left, above the logo). Same visual language as the eyebrow chip
  // so the auth screens read as one family.
  backChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    marginBottom: 14,
  },
  mobileBackChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    marginBottom: 12,
  },
  backChipText: {
    color: '#FF0A6C',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    fontFamily: FONT,
  },

  // Light pink page background so any tiny gap between photo and
  // card blends into the brand palette.
  mobileSafe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  // ScrollView content — flexGrow:1 lets the hero's flex:1 photo
  // grow to fill leftover space on a short form like sign-in.
  mobilePage: {
    flexGrow: 1,
  },

  // White card with rounded TOP corners that tucks under the photo
  // via the negative marginTop in mobileAuthCardStyle. Pulls the
  // shared design tokens so every photo-split auth screen reads as
  // the same family.
  mobileCard: {
    ...mobileAuthCardStyle,
  },

  // Pink eyebrow chip + accent — opens the card with a small
  // brand flourish before the headline.
  mobileEyebrow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    marginBottom: 10,
  },
  mobileEyebrowDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#FF0A6C',
  },
  mobileEyebrowText: {
    color: '#FF0A6C',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontFamily: FONT,
  },
  mobileTitleAccent: { color: '#FF0A6C' },

  // Mobile title matches the welcome screen — same font family,
  // same size + weight, same dark colour. Left-aligned now that
  // there's a card with hierarchy.
  // Slightly smaller + tighter so it visually pairs with the
  // welcome screen's headline without dominating the tighter mobile
  // card on shorter phones.
  mobileTitle: {
    fontFamily: FONT,
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'left',
    marginBottom: 12,
  },

  webSafe: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  webPage: {
    flex: 1,
    flexDirection: 'row',
  },

  // Identical 50/50 split with the welcome page — same overflow,
  // same pink wash backdrop, so any brief gap before the photo
  // loads matches everywhere.
  webLeft: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: '#FFF0F6',
    position: 'relative',
  },

  webImage: {
    width: '100%',
    height: '100%',
  },

  // Soft pink wash on the content side so the white card pops
  // against a coloured backdrop — matches the welcome page and
  // AuthLayout.
  webRight: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF7FB',
    paddingVertical: 40,
    paddingHorizontal: 50,
  },

  // Card sized to match welcome's webCard (580 max-width, 44h/48v
  // padding, 28 radius) so the right-side container is identical
  // across the auth flow. The pink contour keeps the boundary crisp.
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

  webLogo: {
    width: 220,
    height: 55,
    alignSelf: 'center',
    marginBottom: 16,
  },

  googleLogo: {
    width: 18,
    height: 18,
  },

  // Pink eyebrow chip — sits above the headline so the auth screens
  // share a recognisable opening flourish.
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
    backgroundColor: '#FF0A6C',
  },
  webEyebrowText: {
    color: '#FF0A6C',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontFamily: FONT,
  },

  webTitle: {
    fontFamily: FONT,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '900',
    color: '#101828',
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 28,
  },
  // Brand-pink accent word inside the headline.
  webTitleAccent: {
    color: '#FF0A6C',
  },

  // Tighter vertical rhythm so the whole form (2 inputs + 2 buttons
  // + forgot link + footer) fits inside the smaller mobile card
  // without the bottom rows being cut off — that was the user's
  // "I can't see Forgot password" complaint.
  form: {
    width: '100%',
    gap: 10,
  },

  inputGroup: {
    gap: 4,
  },

  // Field labels — matches the registration-page labels (13/700) so the
  // login form reads the same as the rest of the auth flow on mobile.
  label: {
    fontFamily: FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: '#100525',
  },

  input: {
    height: 42,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontFamily: FONT,
    fontSize: 14,
    color: '#100525',
    backgroundColor: '#FFFFFF',
    outlineStyle: 'none' as any,
  },

  inputWithIcon: { position: 'relative' },
  inputWithIconText: { paddingRight: 44 },
  eyeButton: {
    position: 'absolute',
    right: 10,
    top: 0,
    bottom: 0,
    width: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },

  signInButton: {
    height: 44,
    borderRadius: 11,
    backgroundColor: '#FF0062',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },

  signInText: {
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
  },

  googleButton: {
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#D7D9E2',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
  },

  googleText: {
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
  },

  forgotText: {
    fontFamily: FONT,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '700',
    color: '#FF0062',
    textAlign: 'center',
    paddingVertical: 2,
  },

  footer: {
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  footerText: {
    fontFamily: FONT,
    fontSize: 12.5,
    color: '#6B7280',
  },

  signUpText: {
    fontFamily: FONT,
    fontSize: 12.5,
    fontWeight: '900',
    color: '#FF0062',
  },

  // Top row holding the back chip + the small sign-in eyebrow side
  // by side, so the card opens with a single short line instead of
  // two stacked chip rows that ate vertical space.
  mobileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
});
