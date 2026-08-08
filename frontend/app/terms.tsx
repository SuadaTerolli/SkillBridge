/**
 * /terms — Terms of Service page.
 *
 * Linked from the welcome page (/) and every registration form. The visual
 * language matches the rest of the app: off-white page bg, a pink-tinted
 * hero card, and pink-icon section cards listing each clause. The actual
 * legal text is a placeholder — replace before going to production.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF006E';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

type SectionDef = {
  icon: keyof typeof Ionicons.glyphMap;
  number: string;
  title: string;
  body: string;
};

const SECTIONS: SectionDef[] = [
  {
    icon: 'play-circle-outline',
    number: '01',
    title: 'Using SkillBridge',
    body:
      'By creating an account or signing in to SkillBridge you agree to use the ' +
      'platform fairly and lawfully. SkillBridge connects students, professionals ' +
      'and businesses around internships and small jobs — be kind, be honest, and ' +
      "don't misrepresent yourself or your work.",
  },
  {
    icon: 'person-circle-outline',
    number: '02',
    title: 'Your account',
    body:
      'You are responsible for keeping your password secret. Pick something ' +
      "at least 8 characters long that you don't reuse elsewhere. Student " +
      'sign-ups are reviewed by our admin team before activation. Business and ' +
      'professional sign-ups go live once the subscription payment is confirmed.',
  },
  {
    icon: 'cloud-upload-outline',
    number: '03',
    title: 'Content you share',
    body:
      'Anything you upload — CV, profile photo, business logo, student card, ' +
      'descriptions — may be reviewed by our admin team so the platform stays ' +
      "safe. Don't upload content that infringes someone else's rights or " +
      'misrepresents your identity.',
  },
  {
    icon: 'card-outline',
    number: '04',
    title: 'Subscriptions & payments',
    body:
      'Business and professional accounts need an active subscription. Plans ' +
      'renew automatically until cancelled — you can cancel any time and keep ' +
      'access until the end of the current billing period. Payments are ' +
      'processed through PayPal (sandbox during development); your card details ' +
      'are never stored on our servers.',
  },
  {
    icon: 'lock-closed-outline',
    number: '05',
    title: 'Privacy & your data',
    body:
      'We only collect the data needed to run the service. Profile visibility ' +
      'settings let you control who sees you. You can request to delete your ' +
      'account at any time and your associated profile data will be removed.',
  },
  {
    icon: 'shield-checkmark-outline',
    number: '06',
    title: 'Acceptable use',
    body:
      "Don't spam, scrape, harass, or scam other members. Don't apply to jobs " +
      "you don't intend to work, and don't post jobs that aren't real. Repeated " +
      'or serious breaches get the account suspended.',
  },
  {
    icon: 'refresh-outline',
    number: '07',
    title: 'Changes to these terms',
    body:
      'We may update these terms as the product evolves. Significant changes ' +
      'are communicated by email and inside the app, with a chance to review ' +
      'before they take effect.',
  },
];

export default function TermsScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.page}>
          {/* TOP ROW — back + role-style chip. Matches every other page. */}
          <View style={styles.topRow}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => router.back()}
            >
              <Ionicons name="chevron-back" size={18} color={PINK} />
              <Text style={styles.backText}>Back</Text>
            </Pressable>
            <View style={styles.headerChip}>
              <Ionicons name="document-text-outline" size={12} color={PINK} />
              <Text style={styles.headerChipText}>Legal</Text>
            </View>
          </View>

          {/* HERO — pink-tinted card with title + intro line + last-updated. */}
          <View style={styles.hero}>
            <View style={styles.heroAccent} pointerEvents="none" />
            <View style={styles.heroChip}>
              <Ionicons name="sparkles-outline" size={13} color={PINK} />
              <Text style={styles.heroChipText}>Terms of Service</Text>
            </View>
            <Text style={styles.title}>The agreement, in plain English.</Text>
            <Text style={styles.subtitle}>
              These are the rules that apply when you use SkillBridge. We've
              tried to keep them short and clear — read them through, and let
              us know if anything's confusing.
            </Text>
            <View style={styles.metaRow}>
              <View style={styles.metaPill}>
                <Ionicons name="time-outline" size={11} color={PINK} />
                <Text style={styles.metaText}>Last updated · May 2026</Text>
              </View>
              <View style={styles.metaPill}>
                <Ionicons name="book-outline" size={11} color={PINK} />
                <Text style={styles.metaText}>
                  {SECTIONS.length} short sections
                </Text>
              </View>
            </View>
          </View>

          {/* SECTIONS — each is a white card with a pink icon tile, a
              numbered kicker, and a body paragraph. Same chrome as the
              profile and admin pages. */}
          {SECTIONS.map((s) => (
            <Section key={s.number} section={s} />
          ))}

          {/* PLACEHOLDER NOTE — same fine-print box as before, slightly
              friendlier. */}
          <View style={styles.noteCard}>
            <Ionicons name="information-circle-outline" size={18} color={PINK} />
            <Text style={styles.noteText}>
              This is a placeholder version of the Terms of Service. Final
              legal copy will be added before public launch — what you see here
              is the spirit of the agreement, not the binding wording.
            </Text>
          </View>

          {/* CONTACT + ACCEPT — pink primary "Got it" + outlined "Email us"
              so users have a single clear way to respond. */}
          <View style={styles.actionsRow}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && { opacity: 0.92 },
              ]}
              onPress={() => router.back()}
            >
              <Ionicons name="checkmark" size={14} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>Got it</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ section }: { section: SectionDef }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={section.icon} size={15} color={PINK} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.sectionKicker}>SECTION {section.number}</Text>
          <Text style={styles.sectionTitle}>{section.title}</Text>
        </View>
      </View>
      <Text style={styles.body}>{section.body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scrollContent: { flexGrow: 1, paddingBottom: 60 },
  page: {
    width: '100%',
    maxWidth: 880,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 28 : 14,
    paddingTop: 14,
    gap: 12,
  },

  /* ── Top row ── */
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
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
  headerChip: {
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
  headerChipText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 11,
    fontFamily: FONT,
  },

  /* ── Hero card ── */
  hero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: isWeb ? 24 : 18,
    borderWidth: 1,
    borderColor: '#ECECF2',
    position: 'relative',
    overflow: 'hidden',
  },
  heroAccent: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    height: 88,
    backgroundColor: PINK_LIGHT,
  },
  heroChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: PINK_BORDER,
    marginBottom: 12,
    position: 'relative',
  },
  heroChipText: {
    color: PINK,
    fontSize: 11,
    fontWeight: '900',
    fontFamily: FONT,
  },
  title: {
    fontSize: isWeb ? 30 : 22,
    lineHeight: isWeb ? 38 : 28,
    color: TEXT_DARK,
    fontFamily: FONT,
    marginBottom: 8,
    position: 'relative',
  },
  subtitle: {
    fontSize: isWeb ? 14 : 13,
    color: TEXT_MUTED,
    lineHeight: isWeb ? 21 : 19,
    fontFamily: FONT,
    marginBottom: 14,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  metaText: {
    color: PINK,
    fontSize: 10.5,
    fontWeight: '900',
    fontFamily: FONT,
  },

  /* ── Section card ── */
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F6',
  },
  sectionIconBox: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  sectionKicker: {
    fontSize: 10,
    fontWeight: '900',
    color: PINK,
    fontFamily: FONT,
    letterSpacing: 0.6,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: TEXT_DARK,
    fontFamily: FONT,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    color: TEXT_DARK,
    fontFamily: FONT,
    fontWeight: '500',
  },

  /* ── Footer note + actions ── */
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 16,
    padding: 14,
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: TEXT_DARK,
    fontFamily: FONT,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  primaryButton: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    fontFamily: FONT,
  },
});
