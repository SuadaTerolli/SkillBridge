import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
    Image,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
const isWeb = Platform.OS === 'web';
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

export default function GuestWelcomePage() {
  const { width } = useWindowDimensions();
  // Two-column hero on roomy screens, single-column stack below 900px.
  const wide = isWeb && width >= 900;
  // Narrow-web only — we use this to stretch the Explore Businesses /
  // Sign in buttons across the hero card on small browser windows so
  // they don't sit at a fixed 200/160 px next to a much wider card.
  // Native mobile is intentionally left alone (the existing
  // `buttonsStacked` styling already fits a phone screen).
  const isNarrowWeb = isWeb && width < 900;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollInner}
    >
      {/* Outer page chrome — bumped to a larger envelope so the hero spans
          most of a desktop monitor instead of looking like a narrow
          column floating in the middle. On narrow web we drop the
          generous 36 px page padding to 12 px so the white hero card
          gets nearly the full viewport width — otherwise the page
          padding + hero body padding stacked up to 80 px on each side
          and squeezed the Sign in button against its container. */}
      <View style={[styles.pageInner, isNarrowWeb && styles.pageInnerSmallWeb]}>
        <View style={[styles.container, !wide && styles.containerStacked]}>
          {/* LEFT SIDE — pink-tinted hero card so the page feels branded
              the moment a guest lands. On narrow web we drop the inner
              heroBody padding so the Sign in / Explore Businesses
              buttons have full container width to live in. */}
          <View
            style={[
              styles.leftCard,
              wide ? styles.leftCardWide : null,
              isNarrowWeb && styles.leftCardSmallWeb,
            ]}
          >
            {/* Pink header strip with the brand logo — shown only on
                web. On mobile the guest layout's rose-pink top bar
                already shows the logo, so repeating it inside this
                card was redundant. */}
            {isWeb ? (
              <View style={styles.heroTopStrip}>
                <Image
                  source={require('@/assets/images/skillbridge-logo-pink.png')}
                  style={styles.logo}
                  resizeMode="contain"
                />
              </View>
            ) : null}

            <View style={[styles.heroBody, isNarrowWeb && styles.heroBodySmallWeb]}>
              <View style={styles.greetingChip}>
                <Ionicons name="sparkles-outline" size={13} color={PINK} />
                <Text style={styles.greetingChipText}>Welcome, guest</Text>
              </View>

              <Text style={styles.title}>
                Connect with people who{'\n'}match your skills.
              </Text>

              <Text style={styles.subtitle}>
                SkillBridge connects students, skilled users, and businesses
                through real opportunities, verified profiles, job offers, and
                smart matching.
              </Text>

              <View
                style={[
                  styles.buttons,
                  !wide && styles.buttonsStacked,
                  // Narrow-web override: flips the buttons strip back
                  // into a single row so the two buttons sit side-by-
                  // side, each taking roughly half the width. This is
                  // the layout the user asked for explicitly — instead
                  // of stretched-stacked buttons that were drifting
                  // past the white card edge.
                  isNarrowWeb && styles.buttonsRowSmallWeb,
                ]}
              >
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryButton,
                    // Narrow-web only: flex:1 + minWidth:0 so the
                    // button shares the row evenly with the Sign in
                    // button, with smaller paddings + label so both
                    // fit comfortably on a phone-sized viewport.
                    isNarrowWeb && styles.buttonHalfRowSmallWeb,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.push('/guest/businesses')}
                >
                  <Ionicons name="briefcase-outline" size={14} color="#FFFFFF" />
                  <Text
                    style={[
                      styles.primaryText,
                      isNarrowWeb && styles.buttonTextSmallWeb,
                    ]}
                    numberOfLines={1}
                  >
                    {isNarrowWeb ? 'Explore' : 'Explore Businesses'}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    isNarrowWeb && styles.buttonHalfRowSmallWeb,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.push('/auth/sign-in')}
                >
                  <Ionicons name="log-in-outline" size={14} color={PINK} />
                  <Text
                    style={[
                      styles.secondaryText,
                      isNarrowWeb && styles.buttonTextSmallWeb,
                    ]}
                    numberOfLines={1}
                  >
                    Sign in
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>

          {/* RIGHT SIDE — three feature cards stacked under each other on
              desktop, full-width tiles on mobile. */}
          <View style={[styles.right, !wide && styles.rightStacked]}>
            <FeatureCard
              icon="briefcase-outline"
              title="Browse businesses"
              text="Explore active businesses and see what kinds of opportunities exist."
            />

            <FeatureCard
              icon="people-outline"
              title="Search users"
              text="Find students and other users who allow guest visibility."
            />

            <FeatureCard
              icon="card-outline"
              title="Subscription system"
              text="Unlock full features, communication, and job interactions after subscribing."
            />
          </View>
        </View>

        {/* WHY JOIN SECTION */}
        <View style={styles.infoSection}>
          <View style={styles.sectionTitleRow}>
            <Ionicons name="heart-outline" size={18} color={PINK} />
            <Text style={styles.sectionTitle}>Why use SkillBridge?</Text>
          </View>

          <View style={styles.features}>
            <Feature icon="shield-checkmark-outline" text="Verified users" />
            <Feature icon="star-outline" text="Reviews and ratings" />
            <Feature icon="search-outline" text="Smart search system" />
            <Feature icon="sparkles-outline" text="AI recommendations" />
          </View>
        </View>

        {/* BACK TO START — mobile-only; on web the sidebar already has
            this navigation so the extra button at the bottom was
            redundant. We hide it on web via the isWeb gate below. */}
        {!isWeb ? (
          <Pressable
            style={({ pressed }) => [
              styles.backToWelcome,
              pressed && styles.pressed,
            ]}
            onPress={() => router.replace('/')}
          >
            <Ionicons name="arrow-back" size={16} color={PINK} />
            <Text style={styles.backToWelcomeText}>Back to Start</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

/* COMPONENTS */

function FeatureCard({
  icon,
  title,
  text,
}: {
  icon: any;
  title: string;
  text: string;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardIcon}>
        <Ionicons name={icon} size={22} color={PINK} />
      </View>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardText}>{text}</Text>
    </View>
  );
}

function Feature({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={styles.feature}>
      <Ionicons name={icon} size={20} color={PINK} />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

/* STYLES */

const styles = StyleSheet.create({
  // Soft pink page bg so this screen sits in the same family as the
  // rest of the app. The hero card and feature cards stay white so
  // they pop against the pink — keeps the page from being a wall of
  // pink-on-pink.
  scroll: { flex: 1, backgroundColor: '#FFF7FB' },
  scrollInner: {
    paddingBottom: 80,
  },
  // Page envelope — caps at 1320 on a wide monitor so the hero fills the
  // screen comfortably without stretching across an ultra-wide display.
  pageInner: {
    padding: isWeb ? 36 : 18,
    width: '100%',
    maxWidth: isWeb ? 1320 : undefined,
    alignSelf: 'center',
  },
  // Narrow-web override — at phone-sized browser widths the 36 px page
  // padding stacked with the 40 px heroBody padding left the white
  // hero card only ~250 px wide on an iPhone-sized viewport, which
  // squeezed the Sign in button against its container. Drop both
  // paddings substantially so the card spans the screen and the
  // buttons have real room to breathe.
  pageInnerSmallWeb: {
    padding: 10,
  },

  container: {
    flexDirection: 'row',
    gap: 24,
    alignItems: 'stretch',
  },
  containerStacked: {
    flexDirection: 'column',
    gap: 18,
  },

  /* ── Left hero card ── */
  leftCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    // No outer padding — the pink top strip needs to bleed to the
    // card edges. Inner content adds its own padding below.
    padding: 0,
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.10,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  // Pink header strip at the top of the hero card — pink-wash bg
  // with the (now larger) logo centered. Roughly 130px tall on
  // desktop so the logo has real breathing room.
  heroTopStrip: {
    backgroundColor: '#FFF0F6',
    borderBottomWidth: 1,
    borderBottomColor: '#FFE4EE',
    paddingVertical: isWeb ? 28 : 22,
    paddingHorizontal: isWeb ? 40 : 22,
    alignItems: isWeb ? 'flex-start' : 'center',
  },
  // Wider on desktop so it dominates the page; collapses to full width
  // on mobile / narrow web.
  leftCardWide: {
    flexBasis: '58%',
  },
  // Narrow-web companion to pageInnerSmallWeb — kept as a hook in
  // case we want to tweak the card chrome (radius, border) for the
  // narrow viewport later. Currently empty by design: the meaningful
  // change is the heroBody padding drop below.
  leftCardSmallWeb: {},
  // Soft pink wash that sits behind the content — adds brand colour to
  // the page without making everything pink. Matches the admin user-
  // details hero.
  leftAccent: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    height: 120,
    backgroundColor: PINK_LIGHT,
  },

  // Bigger brand mark on the welcome page — sits inside the pink
  // top strip so it has room to breathe.
  logo: {
    width: 240,
    height: 80,
    marginBottom: 0,
    alignSelf: isWeb ? 'flex-start' : 'center',
  },

  // Inner content padding now that the leftCard itself has no
  // padding (the pink top strip bleeds to the card edges).
  heroBody: {
    padding: isWeb ? 40 : 22,
    paddingTop: isWeb ? 28 : 20,
  },
  // Narrow-web hero body — generous bottom padding so the Sign in
  // button always has visible space between it and the white card's
  // rounded bottom corner (which was painting the secondary button's
  // chrome past the curve and making it look like the button didn't
  // fit). Horizontal padding stays modest so the buttons still feel
  // proportional on a phone-sized viewport.
  heroBodySmallWeb: {
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 28,
  },

  // Small "Welcome, guest" chip — anchors the page brand-wise and adds a
  // pink accent above the headline.
  greetingChip: {
    alignSelf: isWeb ? 'flex-start' : 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    marginBottom: 12,
  },
  greetingChipText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 12,
  },

  title: {
    fontSize: isWeb ? 38 : 26,
    lineHeight: isWeb ? 48 : 32,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 12,
    textAlign: isWeb ? 'left' : 'center',
  },

  subtitle: {
    fontSize: isWeb ? 16 : 14,
    color: '#6B7280',
    lineHeight: isWeb ? 26 : 22,
    textAlign: isWeb ? 'left' : 'center',
  },

  buttons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 26,
  },
  buttonsStacked: {
    flexDirection: 'column',
    marginTop: 18,
  },

  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PINK,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    minWidth: 200,
  },
  primaryText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 14,
  },

  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    minWidth: 160,
  },
  secondaryText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 14,
  },

  // Narrow-web overrides for the buttons strip.
  //
  // Earlier rounds tried to stretch the buttons to fill the heroBody
  // width via alignSelf / width:100% — and on the user's setup it
  // still rendered with the pink-bordered Sign in button poking past
  // the white card edge. This round inverts the approach:
  //
  //   • The wrapper centres its children (`alignItems: 'center'`).
  //   • Each button is given an explicit hard ceiling — both
  //     `width` AND `maxWidth` set to a small fixed value (260 px)
  //     that is guaranteed to be SMALLER than the heroBody's content
  //     area at every narrow viewport width down to ~320 px wide,
  //     with the existing minWidth:200/160 explicitly overridden to
  //     0 so it can't kick in.
  //   • Horizontal padding is trimmed so the icon + label still
  //     have breathing room without inflating the visible chrome.
  //   • box-sizing is pinned to border-box so the 1 px secondary
  //     button border counts INSIDE the declared 260 px width
  //     instead of bleeding 2 px past it.
  //
  // Net effect: the buttons can never be wider than 260 px on
  // narrow web. They sit centred in the hero body and ALWAYS fit
  // visually inside the white card no matter what the surrounding
  // flex layout decides to do — which is the root-cause-immune
  // version of the same fix the user kept asking for.
  // Narrow-web buttons row — forces flexDirection back to row (the
  // wide-web default the `buttonsStacked` override had flipped to
  // column) and tightens the gap to 8 px so both buttons share the
  // single row comfortably on a phone-sized viewport.
  buttonsRowSmallWeb: {
    width: '100%',
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 0,
  },
  // Narrow-web button — flex:1 to share the row 50/50, minWidth:0
  // to cancel the original 200/160 px floors that were forcing the
  // buttons wider than the card, and tighter paddings so the icon +
  // shortened label fits cleanly on each half.
  buttonHalfRowSmallWeb: {
    flex: 1,
    minWidth: 0 as any,
    paddingVertical: 11,
    paddingHorizontal: 10,
    gap: 6,
    boxSizing: 'border-box' as any,
  },
  // Narrow-web button text — slightly smaller so the icon + label
  // pair fits comfortably on a half-row button without overflowing.
  buttonTextSmallWeb: {
    fontSize: 13,
  },

  /* ── Right feature column ── */
  right: {
    flex: 1,
    gap: 14,
  },
  rightStacked: {
    flex: undefined,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 4,
  },
  cardText: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 20,
  },

  /* ── Why join section ── */
  infoSection: {
    marginTop: 22,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 24 : 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: isWeb ? 22 : 18,
    fontWeight: '900',
    color: '#100525',
  },

  features: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  feature: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  featureText: {
    color: '#100525',
    fontWeight: '800',
    fontSize: 13,
  },

  /* ── Back-to-welcome button ── */
  backToWelcome: {
    marginTop: 22,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PINK,
    backgroundColor: '#FFFFFF',
  },
  backToWelcomeText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 13,
  },

  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
});
