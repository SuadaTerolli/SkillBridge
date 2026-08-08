/**
 * AuthLayout
 *
 * Two-pane layout for sign-in / sign-up / forgot-password / email-status
 * pages. On WEB at >=900px wide, it shows the photo on the left and the
 * content card on the right (matches the welcome / sign-in pages exactly).
 * Below 900px and on native, it just renders the content full-width so it
 * works the same way on a phone screen.
 *
 * The intent is that every standalone "auth" page on the web feels like a
 * real desktop product — wide canvas, photo, breathing room — instead of a
 * narrow phone-sized card floating in the middle of a 1440px monitor.
 */

import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import type { ReactNode } from 'react';
import HeroPhotoSide from './HeroPhotoSide';
import MobileAuthHero, { mobileAuthCardStyle } from './MobileAuthHero';

const isWeb = Platform.OS === 'web';

type Props = {
  children: ReactNode;
  /** Optional max width for the content column. Defaults to 580 so all
   *  auth screens (sign-in, sign-up, forgot/reset-password, registration)
   *  share the same wide card the welcome page uses. Pages that want a
   *  narrower card (e.g. the email status pages) can pass a smaller
   *  value explicitly. */
  contentMaxWidth?: number;
  /** Optional override for the mobile photo's height ratio (a fraction
   *  of the viewport height). Pages with short content (forgot-password,
   *  email-status, account-created) bump this up so the photo fills
   *  more of the screen and the card doesn't leave a big empty pink
   *  strip beneath. Pages with longer content can pass a smaller
   *  value. Web is unaffected. */
  mobileHeroHeightRatio?: number;
};

export default function AuthLayout({
  children,
  contentMaxWidth = 580,
  mobileHeroHeightRatio,
}: Props) {
  const { width } = useWindowDimensions();
  const splitView = isWeb && width >= 900;

  if (!splitView) {
    // Native + narrow web → "logo + photo + card" hero pattern.
    //
    // Layout (top → bottom):
    //   • Small white strip with the centred pink "skillbridge" mark
    //   • welcome-bg photo filling the leftover vertical space (flex:1)
    //   • White content card with rounded TOP corners that tucks under
    //     the photo via a small negative marginTop
    //
    // The earlier rose-pink static top bar has been removed per design
    // feedback — the logo strip + photo now carry the brand. The whole
    // thing lives inside a flex:1 ScrollView with `flexGrow:1` content
    // so short pages (forgot-password) let the photo balloon to fill
    // the screen, while taller pages (sign-up via its own custom
    // layout) get a normal scroll.
    return (
      <KeyboardAvoidingView
        style={styles.scroll}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.mobileContainer}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <MobileAuthHero heightRatio={mobileHeroHeightRatio} />

          {/* White card lifts up from the photo bottom via the negative
              marginTop in mobileAuthCardStyle. Filling-width on phone
              (no maxWidth cap) so the form uses the full viewport
              breadth. */}
          <View style={styles.mobileCard}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // Wide web → photo | content split. Right pane gets a soft pink wash,
  // and the form content sits inside a white card with a pink contour
  // so the boundary between background and form is crisp instead of
  // mixing with the pink wash.
  return (
    <View style={styles.splitRoot}>
      {/* Photo pane — uses the shared HeroPhotoSide so the blob /
          dot-grid / right-edge feather are identical across every
          auth screen. */}
      <HeroPhotoSide />
      <View style={styles.contentSide}>
        <ScrollView
          style={{ width: '100%' }}
          contentContainerStyle={styles.contentSideInner}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.card, { maxWidth: contentMaxWidth }]}>
            {children}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#FFF7FB' },

  // Mobile ScrollView content. `flexGrow:1` lets the children (logo +
  // photo + card) take the full viewport height when the content is
  // short — the photo's flex:1 then expands to fill the gap. On
  // overflow the ScrollView falls back to natural scrolling.
  mobileContainer: {
    flexGrow: 1,
  },

  // White content card with rounded TOP corners that tucks under the
  // photo bottom via the negative marginTop in mobileAuthCardStyle.
  // Spreads the shared design tokens from MobileAuthHero so every
  // photo-split auth screen reads as the same family.
  mobileCard: {
    ...mobileAuthCardStyle,
  },

  // White card with a pink contour for the WEB split view. Tuned to
  // match the welcome page's webCard so every photo-split auth screen
  // reads as the same family on desktop: same width (580), same
  // generous padding (44h/48v), same rounded corners (28).
  card: {
    width: '100%',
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
    elevation: 3,
  },

  splitRoot: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#FFF7FB',
  },
  // Photo-side styles now live inside the shared HeroPhotoSide
  // component — see components/HeroPhotoSide.tsx. Removing them
  // here keeps this stylesheet focused on the content half.

  // Content side — also a 50% pane, soft pink wash so the white
  // card and the pink-tinted decorations on the photo side feel
  // like one continuous brand atmosphere. The card itself carries
  // a pink contour so the form is still clearly framed.
  contentSide: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  // Vertical 40 + horizontal 50 — tuned to match the welcome page's
  // webRight padding so any AuthLayout-wrapped screen lines up
  // pixel-for-pixel with the welcome screen on a wide monitor.
  contentSideInner: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 50,
  },
});
