// app/choose-plan.tsx — paid plan selection (Business / Other User)
//
// This page is reused for two cases:
//   1. Fresh signup (token from confirmation email present, no auth session).
//      → Shows full prices. PayPal charges the full amount.
//   2. Plan change (signed in, already has an active subscription).
//      → Calls /api/subscriptions/me/prorated-price for each plan and
//        shows the prorated amount + "Regular €X.XX, credit €Y.YY"
//        caption. PayPal charges the prorated amount instead.
//
// One backend endpoint covers both — when there's no active subscription
// the credit is 0 and amountDue == fullPrice. We just always call it.

import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF006E';
const PINK_DEEP = '#E5005F';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

type Pricing = {
  /** Sticker price for the plan (e.g. €6.99). */
  fullPrice: number;
  /** Credit being applied from the user's remaining current-plan days. */
  credit: number;
  /** What we'll actually charge (fullPrice − credit, never < 0). */
  amountDue: number;
};

export default function ChoosePlan() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { width } = useWindowDimensions();

  const accountType = params.type;
  const isBusiness = accountType === 'business';
  const token = String(params.token || '');

  const defaultMonthly = isBusiness ? 6.99 : 3.5;
  const defaultAnnual = isBusiness ? 76.89 : 38.5;

  const [monthly, setMonthly] = useState<Pricing>({
    fullPrice: defaultMonthly,
    credit: 0,
    amountDue: defaultMonthly,
  });
  const [annual, setAnnual] = useState<Pricing>({
    fullPrice: defaultAnnual,
    credit: 0,
    amountDue: defaultAnnual,
  });
  const [loadingPrices, setLoadingPrices] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const t = await getAccessToken();
        if (!t) return;
        setLoadingPrices(true);
        const userTypeParam = isBusiness ? 'BUSINESS' : 'OTHER_USER';
        const [m, a] = await Promise.all([
          fetchPricing(t, userTypeParam, 'MONTHLY'),
          fetchPricing(t, userTypeParam, 'ANNUAL'),
        ]);
        if (cancelled) return;
        if (m) setMonthly(m);
        if (a) setAnnual(a);
      } finally {
        if (!cancelled) setLoadingPrices(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isBusiness]);

  const stack = width < 820;

  // Compute the savings (Monthly × 12 − Annual). Used as a callout on the
  // annual card. Defensive Math.max so a prorated-price quirk can't make
  // this go negative.
  const annualSavings = Math.max(0, monthly.fullPrice * 12 - annual.fullPrice);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollInner}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.pageWrapper}>
        <View style={styles.topRow}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && { opacity: 0.85 },
            ]}
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/');
              }
            }}
          >
            <Ionicons name="chevron-back" size={20} color={PINK} />
          </Pressable>

          {/* Pink step pill — matches the registration pages so the user
              knows they're still mid-onboarding. */}
          <View style={styles.stepPill}>
            <Ionicons name="card-outline" size={12} color={PINK} />
            <Text style={styles.stepPillText}>Step 3 · Choose your plan</Text>
          </View>
        </View>

        <View style={styles.header}>
          <Text style={styles.title}>Pick the plan that fits.</Text>
          <Text style={styles.subtitle}>
            Get the full SkillBridge experience — apply to unlimited jobs,
            message businesses, and unlock the recommendation engine.
          </Text>
        </View>

        <View
          style={[
            styles.cardsWrapper,
            { flexDirection: stack ? 'column' : 'row' },
          ]}
        >
          <PlanCard
            title="Monthly"
            kicker="Flexible"
            pricing={monthly}
            period="/ month"
            description="Billed every month. Cancel any time, no commitment."
            buttonText="Choose Monthly"
            loading={loadingPrices}
            stack={stack}
            onPress={() =>
              router.push({
                pathname: '/payment',
                params: {
                  type: isBusiness ? 'business' : 'user',
                  plan: 'Monthly',
                  price: formatEur(monthly.amountDue),
                  amount: String(monthly.amountDue),
                  token,
                },
              })
            }
          />

          <PlanCard
            title="Annual"
            kicker="Best value"
            pricing={annual}
            period="/ year"
            description={
              annualSavings > 0.5
                ? `Save ${formatEur(annualSavings)} compared to monthly.`
                : 'Billed once per year. Best value.'
            }
            buttonText="Choose Annual"
            badge="1 month free"
            highlighted
            loading={loadingPrices}
            stack={stack}
            onPress={() =>
              router.push({
                pathname: '/payment',
                params: {
                  type: isBusiness ? 'business' : 'user',
                  plan: 'Annual',
                  price: formatEur(annual.amountDue),
                  amount: String(annual.amountDue),
                  token,
                },
              })
            }
          />
        </View>

        {/* Trust strip — three small pill-style reassurances at the foot
            of the page. Keeps the design quiet but on-brand. */}
        <View style={styles.trustStrip}>
          <Trust icon="shield-checkmark-outline" text="7-day money-back" />
          <Trust icon="lock-closed-outline" text="Secured by PayPal" />
          <Trust icon="sync-outline" text="Cancel any time" />
        </View>
      </View>
    </ScrollView>
  );
}

type PlanCardProps = {
  title: string;
  kicker: string;
  pricing: Pricing;
  period: string;
  description: string;
  buttonText: string;
  highlighted?: boolean;
  badge?: string;
  loading?: boolean;
  stack: boolean;
  onPress: () => void;
};

function PlanCard({
  title,
  kicker,
  pricing,
  period,
  description,
  buttonText,
  highlighted,
  badge,
  loading,
  stack,
  onPress,
}: PlanCardProps) {
  const hasCredit = pricing.credit > 0.01;
  return (
    <View
      style={[
        styles.card,
        highlighted && styles.highlightedCard,
        stack && styles.cardStacked,
      ]}
    >
      {highlighted ? <View style={styles.cardAccent} pointerEvents="none" /> : null}

      {badge ? (
        <View style={styles.badge}>
          <Ionicons name="gift-outline" size={11} color="#FFFFFF" />
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}

      <View style={styles.cardHeader}>
        <Text style={[styles.kicker, highlighted && styles.kickerHighlight]}>
          {kicker}
        </Text>
        <Text style={styles.planTitle}>{title}</Text>
      </View>

      <View style={styles.priceRow}>
        <Text style={styles.price}>{formatEur(pricing.amountDue)}</Text>
        <Text style={styles.period}>{period}</Text>
        {loading ? (
          <ActivityIndicator
            size="small"
            color={PINK}
            style={{ marginLeft: 8 }}
          />
        ) : null}
      </View>

      {hasCredit ? (
        <Text style={styles.creditCaption}>
          Regular {formatEur(pricing.fullPrice)} · credit{' '}
          {formatEur(pricing.credit)} from your current plan applied
        </Text>
      ) : null}

      <Text style={styles.description}>{description}</Text>

      <View style={styles.features}>
        <Feature text="Full access to all features" />
        <Feature text="Apply to unlimited jobs" />
        <Feature text="Priority support" />
        {highlighted ? (
          <Feature
            text={`Save 8% vs. monthly`}
            highlight
          />
        ) : null}
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.button,
          !highlighted && styles.buttonOutline,
          pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
        ]}
        onPress={onPress}
      >
        <Text
          style={[
            styles.buttonText,
            !highlighted && styles.buttonOutlineText,
          ]}
        >
          {buttonText}
        </Text>
        <Ionicons
          name="arrow-forward"
          size={16}
          color={highlighted ? '#FFFFFF' : PINK}
        />
      </Pressable>
    </View>
  );
}

async function fetchPricing(
  token: string,
  userType: 'BUSINESS' | 'OTHER_USER',
  planType: 'MONTHLY' | 'ANNUAL',
): Promise<Pricing | null> {
  try {
    const url = `${API_BASE_URL}/api/subscriptions/me/prorated-price?planType=${planType}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return {
      fullPrice: Number(json.fullPrice ?? 0),
      credit: Number(json.credit ?? 0),
      amountDue: Number(json.amountDue ?? 0),
    };
  } catch {
    return null;
  }
}

function formatEur(amount: number) {
  return `€${amount.toFixed(2)}`;
}

function Feature({
  text,
  highlight,
}: {
  text: string;
  highlight?: boolean;
}) {
  return (
    <View style={styles.featureRow}>
      <View
        style={[styles.checkCircle, highlight && styles.checkCircleHighlight]}
      >
        <Ionicons name="checkmark" size={11} color={PINK} />
      </View>
      <Text style={[styles.featureText, highlight && styles.featureTextHighlight]}>
        {text}
      </Text>
    </View>
  );
}

function Trust({
  icon,
  text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}) {
  return (
    <View style={styles.trustPill}>
      <Ionicons name={icon} size={14} color={PINK} />
      <Text style={styles.trustText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#FFF7FB' },
  scrollInner: { flexGrow: 1, alignItems: 'center' },

  pageWrapper: {
    width: '100%',
    maxWidth: 980,
    paddingHorizontal: isWeb ? 32 : 18,
    paddingTop: 28,
    paddingBottom: 60,
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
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

  header: { marginBottom: 24, gap: 6 },
  title: {
    fontSize: isWeb ? 34 : 26,
    lineHeight: isWeb ? 42 : 32,
    fontFamily: FONT,
    color: TEXT_DARK,
  },
  subtitle: {
    fontSize: isWeb ? 15 : 13,
    lineHeight: isWeb ? 22 : 19,
    color: TEXT_MUTED,
    fontFamily: FONT,
  },

  cardsWrapper: {
    width: '100%',
    gap: 16,
    alignItems: 'stretch',
  },

  /* ── Plan card ── */
  card: {
    flex: 1,
    minHeight: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#ECECF2',
    paddingVertical: isWeb ? 28 : 22,
    paddingHorizontal: isWeb ? 26 : 20,
    position: 'relative',
    overflow: 'hidden',
  },
  cardStacked: { minHeight: 0 },
  highlightedCard: {
    borderColor: PINK,
    shadowColor: PINK,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  cardAccent: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    height: 110,
    backgroundColor: PINK_LIGHT,
  },

  badge: {
    position: 'absolute',
    // Was top: -12 (sticking ABOVE the card) — got clipped by the
    // card's overflow: 'hidden' rule, so the "1 month free" pill
    // rendered as a half-visible strip. Moved INSIDE the card at
    // top: 14 / right: 14 so it sits neatly on the pink-tinted
    // accent strip without bleeding past the rounded corner.
    top: 14,
    right: 14,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: PINK,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    shadowColor: PINK,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: FONT,
    fontWeight: '900',
  },

  cardHeader: { marginBottom: 14 },
  kicker: {
    fontSize: 11,
    fontFamily: FONT,
    color: TEXT_MUTED,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  kickerHighlight: { color: PINK },
  planTitle: {
    fontSize: 22,
    fontFamily: FONT,
    color: TEXT_DARK,
  },

  priceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    marginBottom: 6,
  },
  price: {
    fontSize: 38,
    lineHeight: 44,
    fontFamily: FONT,
    color: TEXT_DARK,
    fontWeight: '900',
  },
  period: {
    fontSize: 13,
    color: TEXT_MUTED,
    fontFamily: FONT,
    marginBottom: 6,
  },

  creditCaption: {
    fontSize: 11,
    color: PINK,
    fontFamily: FONT,
    lineHeight: 16,
    marginBottom: 10,
  },

  description: {
    fontSize: 13,
    color: TEXT_MUTED,
    lineHeight: 19,
    fontFamily: FONT,
    marginBottom: 18,
  },

  features: { gap: 8, marginBottom: 20 },
  featureRow: { flexDirection: 'row', alignItems: 'center' },
  checkCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkCircleHighlight: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  featureText: { fontSize: 13, color: TEXT_DARK, fontFamily: FONT, fontWeight: '700' },
  featureTextHighlight: { color: PINK, fontWeight: '900' },

  button: {
    marginTop: 'auto',
    height: 50,
    borderRadius: 14,
    backgroundColor: PINK,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonOutline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FONT,
    fontWeight: '900',
  },
  buttonOutlineText: { color: PINK },

  /* ── Trust strip ── */
  trustStrip: {
    marginTop: 28,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  trustPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  trustText: {
    color: TEXT_DARK,
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: '800',
  },
});
