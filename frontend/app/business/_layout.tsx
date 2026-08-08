import { Ionicons } from '@expo/vector-icons';
import { router, Slot, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
    Alert,
    Animated,
    Image,
    Platform,
    Pressable,
    SafeAreaView,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';

import { API_BASE_URL, getAccessToken } from '@/lib/api';
import {
  getCachedUnreadCount,
  onUnreadChanged,
  publishUnreadCount,
} from '@/lib/notificationsBus';
import { signOutAndGo, supabase } from '@/lib/supabase';
import MobileDrawer, {
  DrawerNavItem,
  HamburgerButton,
} from '@/components/MobileDrawer';
import { prettyAlert } from '@/components/PrettyAlert';
const isWeb = Platform.OS === 'web';

/**
 * Show the "subscription expired" prompt when a paying business lets their
 * subscription lapse and taps any locked nav item. The dialog has a clear
 * "Pay to reactivate" CTA that routes them to /choose-plan, which kicks
 * off PayPal again. We use confirm-style dialogs so the action is
 * one tap away — no extra navigating to find the renew button.
 */
async function expiredNotice() {
  const ok = await prettyAlert({
    title: 'Account expired',
    message:
      'Your subscription is no longer active. Pay to reactivate your account and get back to posting jobs, searching for talent, and receiving notifications.',
    kind: 'warning',
    confirm: true,
    okText: 'Pay to reactivate',
    cancelText: 'Not now',
  });
  if (ok) {
    router.push({
      pathname: '/choose-plan',
      params: { type: 'business' },
    });
  }
}

const navItems = [
  {
    label: 'Jobs',
    icon: 'briefcase-outline',
    activeIcon: 'briefcase',
    path: '/business/jobs',
  },
  {
    label: 'Search',
    icon: 'search-outline',
    activeIcon: 'search',
    path: '/business/search',
  },
  {
    label: 'Notifications',
    icon: 'notifications-outline',
    activeIcon: 'notifications',
    path: '/business/notifications',
  },
  {
    label: 'Profile',
    icon: 'person-outline',
    activeIcon: 'person',
    path: '/business/profile',
  },
] as const;

export default function BusinessLayout() {
  const pathname = usePathname();
  // `useMobileChrome` — true on native (always) and on web when the
  // viewport is narrower than 900 px (phone browser, or laptop with
  // a shrunk window). Drives the sidebar-vs-bottom-nav switch.
  const { width } = useWindowDimensions();
  const useMobileChrome = !isWeb || width < 900;
  // Narrow-web vs native-mobile split — narrow-web gets a hamburger
  // drawer (admin pattern), native keeps the bottom-nav.
  const isNarrowWeb = isWeb && width < 900;
  const isNative = !isWeb;
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Auto-close the drawer after navigation so it doesn't stick open.
  useEffect(() => {
    if (drawerOpen) setDrawerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const [isExpired, setIsExpired] = useState(false);
  // Unread notification count for the badge next to the Notifications
  // nav item. Polled every 60 s, refreshed on pathname change, AND
  // seeded from the shared notification bus cache so the badge paints
  // instantly on first render (no flash of "0").
  const [unread, setUnread] = useState<number>(
    () => getCachedUnreadCount() ?? 0,
  );

  const checkActive = (path: string) => {
    return pathname.startsWith(path);
  };

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(
          `${API_BASE_URL}/api/notifications/unread-count`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok) return;
        const data = await res.json();
        // Backend may return either { count } or { unreadCount }.
        const n = typeof data?.count === 'number'
          ? data.count
          : typeof data?.unreadCount === 'number'
          ? data.unreadCount
          : 0;
        if (!cancelled) {
          setUnread(n);
          // Snapshot the count to the shared cache so the
          // notifications page (or any other screen that mounts
          // next) sees the same number instantly.
          publishUnreadCount(n);
        }
      } catch { /* leave stale rather than flicker */ }
    };
    tick();
    const id = setInterval(tick, 60_000);
    // Bus listener — whenever the notifications page (or anywhere
    // else) publishes a fresh count, adopt the cached value
    // immediately AND re-tick to reconcile with the server.
    const unsubscribe = onUnreadChanged(() => {
      const cached = getCachedUnreadCount();
      if (cached != null) setUnread(cached);
      tick();
    });
    return () => {
      cancelled = true;
      clearInterval(id);
      unsubscribe();
    };
  }, [pathname]);

  // Compute subscription expiration from /api/subscriptions/me. Expired when
  // there's no subscription, the status isn't ACTIVE, or currentPeriodEnd is
  // already in the past. The business profile fetches the same endpoint to
  // render the banner — we don't try to share a single fetch because the
  // layout mounts before the profile page and we want the gate to apply on
  // every page, not just profile.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(`${API_BASE_URL}/api/subscriptions/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          // 404 means no subscription record at all — treat as expired so
          // the user gets pushed to /choose-plan rather than poking around
          // a broken app.
          if (!cancelled) setIsExpired(true);
          return;
        }
        const sub = await res.json();
        const ended = !sub
          || (sub.status && sub.status !== 'ACTIVE')
          || (sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) < new Date());
        if (!cancelled) setIsExpired(!!ended);
      } catch { /* ignore — leave gate off */ }
    })();
    return () => { cancelled = true; };
  }, [pathname]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.container, { flexDirection: useMobileChrome ? 'column' : 'row' }]}>
        {!useMobileChrome && (
          <View style={styles.sidebar}>
            <Image
              source={require('@/assets/images/skillbridge-logo-pink.png')}
              style={styles.logo}
              resizeMode="contain"
            />

            <View style={styles.navList}>
              {navItems.map((item) => (
                <NavItem
                  key={item.label}
                  item={item}
                  active={checkActive(item.path)}
                  locked={isExpired && item.label !== 'Profile'}
                  badge={item.label === 'Notifications' ? unread : 0}
                />
              ))}
            </View>

            {/* Sign out — anchored to the bottom of the rail (the user
                asked for one on every logged-in sidebar). */}
            <Pressable
              style={styles.signOutButton}
              // Optimistic sign-out: navigate first, run the actual
              // supabase signOut in the background. Without this the
              // user sat staring at the previous role's sidebar for
              // the full Supabase network round-trip.
              onPress={() =>
                // Sign-out drops the user back on the welcome page —
                // the spec asks for sign-out to land on the public
                // home screen, not the sign-in form.
                signOutAndGo(() => router.replace('/' as any))
              }
            >
              <Ionicons name="log-out-outline" size={18} color="#FF0A6C" />
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </View>
        )}

        {/* Mobile top bar — rose pink strip with the centred logo.
            On narrow-web we add a hamburger button on the left + a
            same-size spacer on the right so the logo stays centred
            and the drawer opens via tap. Native-mobile keeps the
            bare centred layout (no hamburger). */}
        {useMobileChrome && (
          <View style={[styles.mobileTopBar, isNarrowWeb && styles.mobileTopBarWithHamburger]}>
            {isNarrowWeb ? (
              <HamburgerButton
                onPress={() => setDrawerOpen(true)}
                badge={unread}
              />
            ) : null}
            <Image
              source={require('@/assets/images/skillbridge-logo-pink.png')}
              style={styles.mobileTopLogo}
              resizeMode="contain"
            />
            {isNarrowWeb ? <View style={styles.hamburgerSpacer} /> : null}
          </View>
        )}

        <View style={styles.content}>
          {/* Always-visible expired-account banner. Sits above the
              actual page so the user can pay from anywhere they're
              still allowed to visit (Profile / Edit Profile). */}
          {isExpired ? (
            <Pressable
              style={({ pressed }) => [
                styles.expiredBanner,
                pressed && { opacity: 0.92 },
              ]}
              onPress={() =>
                router.push({
                  pathname: '/choose-plan',
                  params: { type: 'business' },
                })
              }
            >
              <View style={styles.expiredBannerLeft}>
                <View style={styles.expiredBannerIcon}>
                  <Ionicons name="lock-closed" size={14} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.expiredBannerTitle}>
                    Account expired
                  </Text>
                  <Text style={styles.expiredBannerSub}>
                    Pay to reactivate and unlock all features.
                  </Text>
                </View>
              </View>
              <View style={styles.expiredBannerCta}>
                <Text style={styles.expiredBannerCtaText}>Pay now</Text>
                <Ionicons name="arrow-forward" size={13} color="#FF0A6C" />
              </View>
            </Pressable>
          ) : null}

          <Slot />
        </View>

        {/* Native-mobile keeps the bottom nav. Narrow-web swaps in
            the drawer below instead — the same items are reachable
            via the hamburger menu. */}
        {isNative && (
          <View style={styles.bottomNav}>
            {navItems.map((item) => (
              <MobileNavItem
                key={item.label}
                item={item}
                active={checkActive(item.path)}
                locked={isExpired && item.label !== 'Profile'}
                badge={item.label === 'Notifications' ? unread : 0}
              />
            ))}
          </View>
        )}

        {/* Narrow-web slide-in drawer. Hosts the same nav items as the
            wide-web sidebar so the shrunken-laptop experience matches
            the desktop one. Close-on-route-change effect above keeps
            it from sticking open after navigation. */}
        {isNarrowWeb && (
          <MobileDrawer
            visible={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onSignOut={() => signOutAndGo(() => router.replace('/' as any))}
          >
            {navItems.map((item) => (
              <DrawerNavItem
                key={item.label}
                label={item.label}
                icon={item.icon as any}
                activeIcon={item.activeIcon as any}
                active={checkActive(item.path)}
                badge={item.label === 'Notifications' ? unread : 0}
                locked={isExpired && item.label !== 'Profile'}
                onClose={() => setDrawerOpen(false)}
                onPress={() => router.push(item.path as any)}
              />
            ))}
          </MobileDrawer>
        )}
      </View>
    </SafeAreaView>
  );
}

function NavItem({
  item,
  active,
  locked = false,
  badge = 0,
}: {
  item: {
    label: string;
    icon: any;
    activeIcon: any;
    path: string;
  };
  active: boolean;
  locked?: boolean;
  /** Unread badge count. 0 = hidden. */
  badge?: number;
}) {
  const anim = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: active ? 1 : 0,
      useNativeDriver: false,
      friction: 7,
      tension: 90,
    }).start();
  }, [active]);

  const backgroundColor = anim.interpolate({
    inputRange: [0, 1],
    // Idle: transparent (rose rail shows through). Active: brand pink
    // fill so the selected tile pops against the darker backdrop.
    outputRange: ['rgba(255,255,255,0)', '#FF0A6C'],
  });

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 7],
  });

  return (
    <Pressable
      onPress={() => locked ? expiredNotice() : router.push(item.path as any)}
    >
      <Animated.View
        style={[
          styles.navItem,
          {
            backgroundColor,
            transform: [{ translateX }],
            opacity: locked ? 0.4 : 1,
          },
        ]}
      >
        <Ionicons
          name={active ? item.activeIcon : item.icon}
          size={22}
          color={active ? '#FFFFFF' : '#7A2645'}
        />

        <Text style={[styles.navText, active && styles.navTextActive]}>
          {item.label}
        </Text>

        {/* Unread-count pill on the Notifications row. Hidden on every
            other row (caller passes badge=0). Capped at 99+ so it
            doesn't expand the row. */}
        {badge > 0 ? (
          <View style={styles.notifBadge}>
            <Text style={styles.notifBadgeText}>
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        ) : null}

        {active && badge === 0 && <View style={styles.activeDot} />}
        {locked ? (
          <View style={styles.payPill}>
            <Ionicons name="lock-closed" size={9} color="#FFFFFF" />
            <Text style={styles.payPillText}>Pay</Text>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

function MobileNavItem({
  item,
  active,
  locked = false,
  badge = 0,
}: {
  item: {
    label: string;
    icon: any;
    activeIcon: any;
    path: string;
  };
  active: boolean;
  locked?: boolean;
  badge?: number;
}) {
  const anim = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: active ? 1 : 0,
      useNativeDriver: false,
      friction: 7,
      tension: 90,
    }).start();
  }, [active]);

  // Quiet bottom-nav animation — icon tile fades from a light pink
  // resting fill to brand pink on activation. No vertical bounce, no
  // scale, no movement when tapped — just a clean color flip. Matches
  // the student / other-user layouts.
  const backgroundColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#FFF0F6', '#FF0A6C'],
  });

  return (
    <Pressable
      style={[styles.mobileItem, locked && { opacity: 0.55 }]}
      onPress={() => locked ? expiredNotice() : router.push(item.path as any)}
    >
      <Animated.View
        style={[
          styles.mobileIconBox,
          {
            backgroundColor,
          },
        ]}
      >
        <Ionicons
          name={active ? item.activeIcon : item.icon}
          size={22}
          color={active ? '#FFFFFF' : '#7A2645'}
        />
        {badge > 0 ? (
          <View style={styles.mobileNotifBadge}>
            <Text style={styles.mobileNotifBadgeText}>
              {badge > 9 ? '9+' : badge}
            </Text>
          </View>
        ) : null}
        {locked ? (
          <View style={styles.mobileLockBadge}>
            <Ionicons name="lock-closed" size={8} color="#FFFFFF" />
          </View>
        ) : null}
      </Animated.View>

      <Text style={[styles.mobileText, active && styles.mobileTextActive]}>
        {item.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  container: {
    flex: 1,
    flexDirection: isWeb ? 'row' : 'column',
  },
  sidebar: {
    width: 255,
    // Darker "vintage rose" rail — same family as admin / student /
    // other-user / guest sidebars, all sharing the new deeper pink.
    backgroundColor: '#EFBBCC',
    paddingTop: 22,
    paddingHorizontal: 18,
    paddingBottom: 22,
    borderRightWidth: 1,
    borderRightColor: '#D89AAB',
  },
  // Bottom-anchored sign-out — white with pink contour, mirroring the
  // student / other-user sidebars.
  signOutButton: {
    marginTop: 'auto',
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  signOutText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 13,
  },
  logo: {
    // Bigger brand mark — the rose rail can carry it.
    width: 250,
    height: 88,
    alignSelf: 'center',
    marginBottom: 26,
  },
  navList: {
    gap: 8,
  },
  navItem: {
    height: 48,
    borderRadius: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    position: 'relative',
    // Subtle white contour on the rose rail. Active state overrides
    // the fill via the animated backgroundColor above.
    borderWidth: 1,
    borderColor: 'rgba(122, 38, 69, 0.18)',
  },
  navText: {
    fontSize: 14,
    color: '#7A2645',
    fontWeight: '700',
  },
  navTextActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  activeDot: {
    position: 'absolute',
    right: 14,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  content: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  // Rose-pink mobile top bar with the centered logo — mirrors the
  // web sidebar colour so mobile users see the same brand chrome.
  mobileTopBar: {
    height: 60,
    backgroundColor: '#EFBBCC',
    borderBottomWidth: 1,
    borderBottomColor: '#D89AAB',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  // Narrow-web only — hamburger | logo | spacer row so the logo
  // stays optically centred while leaving space for the menu button.
  mobileTopBarWithHamburger: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  hamburgerSpacer: { width: 44, height: 44 },
  mobileTopLogo: {
    width: 170,
    height: 44,
  },
  bottomNav: {
    height: 78,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#ECECF2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingBottom: 8,
  },
  mobileItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  // Bumped to 40 with a slightly tighter radius so the larger 22-px
  // icon inside has breathing room and the tap target reads as a
  // clean pill.
  mobileIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileText: {
    fontSize: 10,
    color: '#9CA3AF',
    fontWeight: '700',
  },
  mobileTextActive: {
    color: '#FF0A6C',
    fontWeight: '900',
  },

  // Unread-notification pill that sits to the right of the
  // Notifications row when there are unread notifications. Solid
  // pink against the rose rail so the count pops at a glance.
  notifBadge: {
    marginLeft: 'auto',
    backgroundColor: '#FF0A6C',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  // Mobile bottom-nav variant — circular badge anchored to the top
  // right of the icon tile.
  mobileNotifBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    backgroundColor: '#FF0A6C',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  mobileNotifBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' },

  // Pink pill that replaces the bare lock icon next to a locked
  // sidebar item. Reads "🔒 Pay" so the user instantly understands
  // why the button is greyed and how to fix it.
  payPill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  payPillText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },

  // Tiny lock badge in the corner of a locked bottom-nav icon —
  // mobile-side equivalent of the sidebar "Pay" pill.
  mobileLockBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },

  // Solid-pink expired-account banner across the top of every business
  // page when the subscription is no longer active. Pressing it
  // routes straight to /choose-plan (same as tapping a locked nav).
  expiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FF0A6C',
  },
  expiredBannerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  expiredBannerIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  expiredBannerTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.2,
  },
  expiredBannerSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
  },
  // White pill on the right — calls out "Pay now" with the pink text
  // so the call to action pops against the pink banner.
  expiredBannerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  expiredBannerCtaText: {
    color: '#FF0A6C',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },
});