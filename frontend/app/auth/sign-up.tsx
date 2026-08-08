import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import MobileAuthHero, { mobileAuthCardStyle } from '../../components/MobileAuthHero';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF006E';
const PINK_DEEP = '#E5005F';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

export default function SignUpScreen() {
  const { width } = useWindowDimensions();

  // Cards stack on phones + narrow web; three-up on roomy screens.
  const stack = !isWeb || width < 900;

  return (
    // Plain View so the welcome-bg photo bleeds to the top of the
    // screen behind the status bar — no white strip above. The hero
    // handles its own safe-area inset internally.
    <View style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {/* Mobile-only hero — welcome-bg photo with the pink logo
            overlaid. Web hides the hero (returns null). A wider
            aspect ratio (1.3) shortens the photo so sign-up's long
            role list still fits without endless scrolling, while
            keeping both people visible. */}
        {/* Default photo size — matches every other welcome-bg
            mobile page per the user's "all photos same proportions"
            feedback. */}
        {!isWeb ? <MobileAuthHero /> : null}

        <View style={[styles.page, !isWeb && styles.pageMobile]}>
          {/* Top row — back + step pill in a single row so the change-role
              action is always reachable in one tap. */}
          <View style={styles.topRow}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => router.replace('/')}
            >
              <Ionicons name="chevron-back" size={18} color={PINK} />
              <Text style={styles.backText}>Back to start</Text>
            </Pressable>

            <View style={styles.stepPill}>
              <Ionicons name="person-add-outline" size={12} color={PINK} />
              <Text style={styles.stepPillText}>Step 1 · Pick a role</Text>
            </View>
          </View>

          {/* Hero container — pink-tinted card with the headline + intro.
              Replaces the loose centered text that used to float at the
              top of the page. The pink "skillbridge" mark sits above the
              headline on web so the brand is the first thing the user
              reads when they land on this page. */}
          <View style={styles.hero}>
            <View style={styles.heroAccent} pointerEvents="none" />
            {isWeb ? (
              <Image
                source={require('@/assets/images/skillbridge-logo-pink.png')}
                style={styles.heroLogo}
                resizeMode="contain"
              />
            ) : null}
            <View style={styles.heroChip}>
              <Ionicons name="sparkles-outline" size={13} color={PINK} />
              <Text style={styles.heroChipText}>Welcome to SkillBridge</Text>
            </View>
            <Text style={styles.title}>Create your account</Text>
            <Text style={styles.subtitle}>
              Pick the role that fits you. Students join for free, businesses
              and skilled users subscribe to unlock the whole platform.
            </Text>
          </View>

          {/* Role cards. On wide screens (≥900 px) they sit three-up
              with the full-chrome "highlighted" treatment. On mobile +
              narrow web they stack as a quieter numbered list — 1/2/3
              indicator on the left, smaller icon, lighter borders, no
              pink glow — so the page feels less like a wall of bright
              pink boxes. */}
          <View
            style={[
              styles.cardsWrapper,
              { flexDirection: stack ? 'column' : 'row' },
            ]}
          >
            <AccountCard
              index={1}
              kicker="Free"
              kickerColor="#16A34A"
              icon="school-outline"
              title="Student"
              description="Find internships and small jobs. Free with a valid student card."
              buttonText="Join as Student"
              stack={stack}
              highlighted={!stack}
              onPress={() => router.push('/auth/register-student')}
            />

            <AccountCard
              index={2}
              kicker="Subscription"
              kickerColor={PINK}
              icon="person-outline"
              title="Other User"
              description="Not a student? Apply to jobs as a skilled professional with a paid plan."
              buttonText="Join as Other User"
              stack={stack}
              highlighted={!stack}
              onPress={() => router.push('/auth/register-user')}
            />

            <AccountCard
              index={3}
              kicker="Subscription"
              kickerColor={PINK}
              icon="briefcase-outline"
              title="Business"
              description="Post jobs and find the right people. Pay-as-you-go monthly or annual."
              buttonText="Join as Business"
              stack={stack}
              highlighted={!stack}
              onPress={() => router.push('/auth/register-business')}
            />
          </View>

          {/* Sign-in line + terms — same content, tighter layout. */}
          <View style={styles.footer}>
            <Pressable
              onPress={() => router.push('/auth/sign-in')}
              style={({ pressed }) => [
                styles.signInLine,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.signInLineText}>
                Already have an account?{' '}
                <Text style={styles.signInLink}>Sign In</Text>
              </Text>
            </Pressable>

            <Text style={styles.tos}>
              By signing up, you agree to our{' '}
              <Text style={styles.tosLink} onPress={() => router.push('/terms')}>
                Terms of Service
              </Text>
              .
            </Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

type AccountCardProps = {
  /** 1-based position. Shown as a numbered indicator on the left of the
   *  compact mobile/stacked layout. */
  index: number;
  kicker: string;
  kickerColor: string;
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
  title: string;
  description: string;
  buttonText: string;
  stack: boolean;
  highlighted?: boolean;
  onPress: () => void;
};

function AccountCard({
  index,
  kicker,
  kickerColor,
  icon,
  title,
  description,
  buttonText,
  stack,
  highlighted,
  onPress,
}: AccountCardProps) {
  // Mobile / narrow web: render a quieter "numbered list row". The
  // three roles become a clean numbered list with light borders, a
  // small icon, and a single arrow CTA — no pink glow, no bright
  // accent strip, no full-width pink button under each card. This
  // is what the user asked for so the page stops "hurting the eye"
  // with a wall of bright pink boxes.
  if (stack) {
    return (
      <Pressable
        style={({ pressed }: any) => [
          styles.compactCard,
          pressed && styles.cardPressed,
        ]}
        onPress={onPress}
      >
        {/* Numbered chip on the left — light pink pill with the
            position number so the user clearly reads the cards
            as Steps 1, 2, 3 of role selection. */}
        <View style={styles.compactNumber}>
          <Text style={styles.compactNumberText}>{index}</Text>
        </View>

        {/* Small pink-tinted icon tile — much smaller than the
            full-card iconBox so it doesn't dominate the row. */}
        <View style={styles.compactIcon}>
          <Ionicons name={icon} size={18} color={PINK} />
        </View>

        <View style={styles.compactBody}>
          <View style={styles.compactTitleRow}>
            <Text style={styles.compactTitle}>{title}</Text>
            <Text style={[styles.compactKicker, { color: kickerColor }]}>
              {kicker}
            </Text>
          </View>
          <Text style={styles.compactDescription} numberOfLines={2}>
            {description}
          </Text>
        </View>

        {/* Subtle chevron — the whole row is the tap target. No
            big pink "Join as …" button here. */}
        <Ionicons name="chevron-forward" size={20} color={PINK} />
      </Pressable>
    );
  }

  // Wide web layout — unchanged: full-chrome highlighted card with the
  // big pink "Join as …" button at the bottom.
  return (
    <Pressable
      style={({ pressed, hovered }: any) => [
        styles.card,
        styles.cardRow,
        highlighted && styles.cardHighlighted,
        hovered && styles.cardHover,
        pressed && styles.cardPressed,
      ]}
      onPress={onPress}
    >
      {highlighted ? (
        <View style={styles.cardAccent} pointerEvents="none" />
      ) : null}

      <View style={styles.cardHeader}>
        <View
          style={[
            styles.iconBox,
            highlighted && styles.iconBoxHighlighted,
          ]}
        >
          <Ionicons name={icon} size={26} color={highlighted ? '#FFFFFF' : PINK} />
        </View>
        <Text
          style={[
            styles.kicker,
            { color: kickerColor },
          ]}
        >
          {kicker}
        </Text>
      </View>

      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardDescription}>{description}</Text>

      <View style={styles.joinButton}>
        <Text style={styles.joinButtonText}>{buttonText}</Text>
        <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scroll: { flex: 1, backgroundColor: '#FFF7FB' },
  // flexGrow lets the MobileAuthHero's flex:1 photo stretch on short
  // viewports; on a tall sign-up page it falls back to natural scroll.
  scrollContent: { flexGrow: 1, alignItems: 'center' },

  page: {
    width: '100%',
    maxWidth: 1200,
    paddingHorizontal: isWeb ? 36 : 18,
    paddingTop: isWeb ? 28 : 18,
    paddingBottom: 60,
  },
  // Mobile-only variant — wraps the content in a white card with
  // rounded TOP corners that pops up over the hero photo. Pulls in
  // the shared mobileAuthCardStyle tokens so every photo-split auth
  // page reads as the same family.
  pageMobile: {
    ...mobileAuthCardStyle,
    paddingHorizontal: 18,
    paddingTop: 22,
  },

  /* ── Top row ── */
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 18,
    flexWrap: 'wrap',
  },
  // Back-to-start button — in-row pink pill so the role change is one tap
  // away from anywhere on this page.
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  backText: {
    color: PINK,
    fontSize: 12,
    fontWeight: '900',
    fontFamily: FONT,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  stepPillText: {
    color: PINK,
    fontSize: 11,
    fontWeight: '900',
    fontFamily: FONT,
  },

  /* ── Hero ── */
  hero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 28 : 20,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginBottom: 20,
    position: 'relative',
    overflow: 'hidden',
  },
  // Pink strip at the top of the hero. Tuned to be a touch taller
  // than the logo so the brand mark sits centred inside it with a
  // little breathing room on top and bottom.
  heroAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 96,
    backgroundColor: PINK_LIGHT,
  },
  // Pink "skillbridge" mark above the welcome-chip / headline on web.
  // Sized 240×72 so it sits cleanly inside the 96-tall heroAccent
  // strip (12 px breathing room above + below). No negative margin
  // — the logo is anchored to flex-start which already aligns it to
  // the inner-left edge of the hero card, lined up with the chip /
  // headline / subtitle below. Web-only — mobile already shows the
  // logo inside the welcome-bg hero above the card.
  heroLogo: {
    width: 240,
    height: 72,
    alignSelf: 'flex-start',
    marginTop: -2,
    marginBottom: 16,
  },
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    marginBottom: 12,
  },
  heroChipText: {
    color: PINK,
    fontSize: 11,
    fontWeight: '900',
    fontFamily: FONT,
  },
  title: {
    // Was 26 / 32 on mobile — felt large compared to the rest of the
    // mobile chrome. Trimmed to 21 / 28 so the role hero strip
    // breathes better next to the chip-headline-subtitle stack.
    fontSize: isWeb ? 34 : 21,
    lineHeight: isWeb ? 42 : 28,
    color: TEXT_DARK,
    fontFamily: FONT,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: isWeb ? 15 : 13,
    color: TEXT_MUTED,
    lineHeight: isWeb ? 22 : 19,
    fontFamily: FONT,
    maxWidth: 720,
  },

  /* ── Cards ── */
  cardsWrapper: {
    // Tighter gap between the compact mobile rows; wide-web cards
    // override with their own margins via flex layout.
    gap: isWeb ? 16 : 10,
    alignItems: 'stretch',
  },

  /* ── Compact (mobile / narrow web) role row ── */
  // Quieter alternative to the big highlighted cards used on wide
  // web. Light grey borders, no pink glow, small icon, numbered
  // chip on the left, single chevron CTA. Less eye-hurting than the
  // earlier mobile design where every card was a bright pink box.
  compactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  compactNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactNumberText: {
    color: PINK,
    fontSize: 13,
    fontWeight: '900',
    fontFamily: FONT,
  },
  compactIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactBody: {
    flex: 1,
    gap: 2,
  },
  compactTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  compactTitle: {
    fontSize: 15,
    fontFamily: FONT,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  compactKicker: {
    fontSize: 9.5,
    fontWeight: '900',
    fontFamily: FONT,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  compactDescription: {
    fontSize: 11.5,
    lineHeight: 16,
    color: TEXT_MUTED,
    fontFamily: FONT,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFE9F2',
    borderRadius: 20,
    // Tighter on mobile so the three stacked role cards aren't an
    // eye-hurting wall of large boxes.
    padding: isWeb ? 24 : 14,
    overflow: 'hidden',
    position: 'relative',
  },
  cardRow: { flex: 1, minHeight: 320 },
  cardStack: { width: '100%', minHeight: 0 },
  cardHighlighted: {
    borderColor: PINK,
    shadowColor: PINK,
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  // Soft pink strip behind the icon. On web there's enough room above the
  // title for a 90-tall accent; on mobile the same height bleeds into the
  // role name (Student / Other User / Business), so we cap it shorter and
  // give the title some breathing room via cardTitle marginTop below.
  cardAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: isWeb ? 90 : 56,
    backgroundColor: PINK_LIGHT,
  },
  cardHover: {
    borderColor: PINK,
    shadowColor: PINK,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
  },
  cardPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.95,
  },

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: isWeb ? 14 : 10,
    position: 'relative',
  },
  iconBox: {
    width: isWeb ? 56 : 40,
    height: isWeb ? 56 : 40,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxHighlighted: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '900',
    fontFamily: FONT,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },

  cardTitle: {
    fontSize: isWeb ? 22 : 16,
    color: TEXT_DARK,
    fontFamily: FONT,
    fontWeight: '900',
    marginBottom: 4,
    marginTop: isWeb ? 0 : 2,
    position: 'relative',
  },
  cardDescription: {
    fontSize: isWeb ? 14 : 12,
    lineHeight: isWeb ? 21 : 17,
    color: TEXT_MUTED,
    fontFamily: FONT,
    marginBottom: isWeb ? 22 : 14,
    position: 'relative',
  },

  joinButton: {
    marginTop: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: isWeb ? 48 : 40,
    borderRadius: 12,
    backgroundColor: PINK,
  },
  joinButtonText: {
    fontSize: isWeb ? 14 : 12.5,
    fontFamily: FONT,
    color: '#FFFFFF',
    fontWeight: '900',
  },

  /* ── Footer ── */
  footer: {
    marginTop: 26,
    alignItems: 'center',
    gap: 8,
  },
  signInLine: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  signInLineText: {
    color: TEXT_MUTED,
    fontFamily: FONT,
    fontSize: 13,
  },
  signInLink: {
    color: PINK,
    fontWeight: '900',
  },
  tos: {
    color: '#9CA3AF',
    fontFamily: FONT,
    fontSize: 12,
    textAlign: 'center',
  },
  tosLink: { color: PINK, fontWeight: '900' },
});
