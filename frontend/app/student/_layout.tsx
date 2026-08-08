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
import { prettyAlert } from '@/components/PrettyAlert';
import MobileDrawer, {
  DrawerNavItem,
  HamburgerButton,
} from '@/components/MobileDrawer';
const isWeb = Platform.OS === 'web';

/**
 * Tap handler that respects the "expired account" gate. When the student's
 * accountExpiresAt has passed:
 *   • Only the Profile tab is allowed to navigate.
 *   • Any other tab pops an alert explaining the situation, with two
 *     suggested next steps (renew or switch to an Other-User account).
 * This is the same gating that lives in lib/adminAuth's RequireAdminPermission
 * for admins — we just hand-roll it here because students don't have a full
 * provider yet.
 */
function expiredNotice() {
  void prettyAlert({
    title: 'Account expired',
    message:
      'Your student account has expired. Sign up as Other User, or renew your student account from your profile.',
    kind: 'warning',
  });
}

const navItems = [
  {
    label: 'Home',
    icon: 'home-outline',
    activeIcon: 'home',
    path: '/student/businesses/',
    activePaths: ['/student/businesses', '/student/jobs'],
    hasSubmenu: true,
  },
  {
    label: 'Recommendations',
    icon: 'sparkles-outline',
    activeIcon: 'sparkles',
    path: '/student/recommendations',
    activePaths: ['/student/recommendations'],
    hasSubmenu: false,
  },
  {
    label: 'Notifications',
    icon: 'notifications-outline',
    activeIcon: 'notifications',
    path: '/student/notifications',
    activePaths: ['/student/notifications'],
    hasSubmenu: false,
  },
  {
    label: 'Profile',
    icon: 'person-outline',
    activeIcon: 'person',
    path: '/student/profile',
    activePaths: ['/student/profile', '/student/edit-profile'],
    hasSubmenu: false,
  },
] as const;

export default function StudentLayout() {
  const pathname = usePathname();
  // `useMobileChrome` = true when we should render the rose-pink top
  // bar + bottom nav (the "phone" chrome) instead of the desktop
  // sidebar. True on native always, AND on web when the viewport is
  // narrower than 900 px (phone browser, or laptop with a shrunk
  // window). The module-level `isWeb` constant for styles is
  // untouched, so the desktop-vs-mobile sizing in StyleSheet.create
  // still works as before; this only swaps the chrome.
  const { width } = useWindowDimensions();
  const useMobileChrome = !isWeb || width < 900;
  // Narrow-web (a phone-sized browser window on a desktop) vs true
  // native-mobile. Both currently flow through `useMobileChrome`, but
  // we split them so narrow-web can swap the bottom-nav for a
  // hamburger-driven drawer (same chrome admin uses) while leaving
  // native-mobile's bottom-nav UX completely untouched.
  const isNarrowWeb = isWeb && width < 900;
  const isNative = !isWeb;
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Viewport-width-gated layout. Wide viewport (laptop / iPad-
  // landscape browser) gets the left sidebar; narrow viewport
  // (phone browser, shrunk laptop window, OR real native phone)
  // gets the rose-pink top bar + bottom nav. Previously gated on
  // Platform.OS === 'web' which broke when someone opened the
  // deploy URL on a phone — they'd see the desktop sidebar
  // squeezed into a 390-px viewport.
  const [homeHover, setHomeHover] = useState(false);
  // Seed from the shared cache so the sidebar badge can paint
  // INSTANTLY on first render if another screen already fetched the
  // count this session — no 60 s wait, no flash of "0".
  const [unread, setUnread] = useState<number>(() => getCachedUnreadCount() ?? 0);
  const [isExpired, setIsExpired] = useState(false);
  // Mobile-only state for the "Home → Businesses / Jobs" sub-menu. Toggled
  // by tapping the Home tab on a phone (where hover doesn't exist).
  const [mobileHomeOpen, setMobileHomeOpen] = useState(false);

  // Close the narrow-web drawer whenever the route changes. Without
  // this the drawer stays open after a tap navigates to a new page.
  // Mirrors admin/_layout.tsx.
  useEffect(() => {
    if (drawerOpen) setDrawerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const isActive = (paths: readonly string[]) =>
    paths.some((p) => pathname.startsWith(p));

  // Pull the student's own profile once and any time the pathname changes
  // (so coming back to the layout after a renewal flips the gate off without
  // a full reload). isExpired comes straight from the backend's computed
  // field — see StudentResponse.fromEntity.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(`${API_BASE_URL}/api/students/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const me = await res.json();
        if (!cancelled) setIsExpired(!!me?.isExpired);
      } catch { /* ignore — leave gate off if we can't check */ }
    })();
    return () => { cancelled = true; };
  }, [pathname]);

  // Poll the unread-count endpoint so the sidebar badge stays in sync as
  // new notifications arrive. Re-fetches when pathname changes (e.g. user
  // navigates back from /student/notifications which marks all read), when
  // a notification is read elsewhere (via the notificationsBus event), and
  // every 60 s as a safety net.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(`${API_BASE_URL}/api/notifications/unread-count`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        // Backend returns either { count: number } or { unreadCount: number };
        // accept both so this works either way.
        const n = typeof data?.count === 'number'
          ? data.count
          : typeof data?.unreadCount === 'number'
          ? data.unreadCount
          : 0;
        if (!cancelled) {
          setUnread(n);
          // Snapshot to the shared cache so the next mounted screen
          // (or a re-mount of this layout) paints with the right
          // number immediately, no extra fetch.
          publishUnreadCount(n);
        }
      } catch {
        // Network blip — leave stale count rather than flicker to 0.
      }
    };
    tick();
    const id = setInterval(tick, 60_000);
    // Bus listener — fires on emitUnreadChanged() and on every
    // publishUnreadCount() call. We adopt the cached value
    // immediately (no flash), then re-tick to reconcile with the
    // server.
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

  return (
    <SafeAreaView style={styles.safe}>
      {/* Wide viewport → sidebar+content row; narrow → top-bar +
          content + bottom-nav column. Inline override on
          flexDirection so the styles.container static value
          (which uses the constant `isWeb`) doesn't fight the
          viewport-based choice. */}
      <View style={[styles.container, { flexDirection: useMobileChrome ? 'column' : 'row' }]}>
        {!useMobileChrome && (
          <View style={styles.sidebar}>
            <View style={styles.logoContainer}>
              <Image
                source={require('@/assets/images/skillbridge-logo-pink.png')}
                style={styles.logo}
                resizeMode="contain"
              />
            </View>

            <View style={styles.webNav}>
              {/* Nav items + a "Sign out" button anchored at the very
                  bottom of the sidebar via marginTop: 'auto' on the
                  signOut style. The user asked for a sign-out near
                  the end of every logged-in user's sidebar (admin
                  already has one). */}
              {navItems.map((item) => {
                const active = isActive(item.activePaths);

                return (
                  <View
                    key={item.label}
                    // react-native-web's <View> renders to a <div> which DOES
                    // accept onMouseEnter / onMouseLeave, but the View prop
                    // types in @types/react-native do not expose them. Cast
                    // the spread props to `any` so TypeScript stops complaining
                    // while keeping the behavior.
                    {...({
                      onMouseEnter: () =>
                        item.hasSubmenu && setHomeHover(true),
                      onMouseLeave: () =>
                        item.hasSubmenu && setHomeHover(false),
                    } as any)}
                    style={{ position: 'relative' }}
                  >
                    <AnimatedNavItem
                      item={item}
                      active={active}
                      type="web"
                      // Pass the unread badge count only to the
                      // Notifications row — every other row gets 0.
                      badge={item.label === 'Notifications' ? unread : 0}
                      // If the account is expired, every tab except Profile
                      // becomes a locked tap that pops the "expired" notice.
                      locked={isExpired && item.label !== 'Profile'}
                    />

                    {item.hasSubmenu && homeHover && !isExpired && (
                      <View style={styles.submenu}>
                        <Pressable
                          style={[
                            styles.submenuItem,
                            pathname.startsWith('/student/businesses') &&
                              styles.submenuItemActive,
                          ]}
                          onPress={() =>
                            isExpired
                              ? expiredNotice()
                              : router.push('/student/businesses')
                          }
                        >
                          <Text
                            style={[
                              styles.submenuText,
                              pathname.startsWith('/student/businesses') &&
                                styles.submenuTextActive,
                            ]}
                          >
                            Businesses
                          </Text>
                        </Pressable>

                        <Pressable
                          style={[
                            styles.submenuItem,
                            pathname.startsWith('/student/jobs') &&
                              styles.submenuItemActive,
                          ]}
                          onPress={() =>
                            isExpired
                              ? expiredNotice()
                              : router.push('/student/jobs/home')
                          }
                        >
                          <Text
                            style={[
                              styles.submenuText,
                              pathname.startsWith('/student/jobs') &&
                                styles.submenuTextActive,
                            ]}
                          >
                            Jobs
                          </Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>

            {/* Sign out — pushed to the bottom of the sidebar via
                marginTop: 'auto'. White button with brand-pink contour
                so it reads against the rose rail without competing
                with the active nav-pink. */}
            <Pressable
              style={styles.signOutButton}
              // Optimistic — navigate first, run signOut in background.
              onPress={() =>
                signOutAndGo(() => router.replace('/' as any))
              }
            >
              <Ionicons name="log-out-outline" size={18} color="#FF0A6C" />
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </View>
        )}

        {/* Mobile top bar — rose pink strip with the brand logo.
            On narrow-web we ALSO render a hamburger button on the
            left (and a same-size spacer on the right) so the logo
            stays optically centred and the drawer can open via tap.
            Native-mobile renders the logo alone, as before — the
            bottom-nav still drives navigation there. */}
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
          <Slot />
        </View>

        {/* Native-mobile only: floating Home → Businesses/Jobs submenu
            anchored above the bottom nav. Gated on `isNative` (was
            `useMobileChrome`) so narrow-web doesn't double up with the
            drawer that now surfaces Businesses + Jobs as its own rows. */}
        {isNative && mobileHomeOpen && (
          <Pressable
            style={styles.mobileSubmenuBackdrop}
            onPress={() => setMobileHomeOpen(false)}
          >
            <View style={styles.mobileSubmenu}>
              <Pressable
                style={styles.mobileSubmenuItem}
                onPress={() => {
                  setMobileHomeOpen(false);
                  if (isExpired) { expiredNotice(); return; }
                  router.push('/student/businesses');
                }}
              >
                <Ionicons name="business-outline" size={18} color="#FF0A6C" />
                <Text style={styles.mobileSubmenuText}>Businesses</Text>
              </Pressable>
              <Pressable
                style={styles.mobileSubmenuItem}
                onPress={() => {
                  setMobileHomeOpen(false);
                  if (isExpired) { expiredNotice(); return; }
                  router.push('/student/jobs/home');
                }}
              >
                <Ionicons name="briefcase-outline" size={18} color="#FF0A6C" />
                <Text style={styles.mobileSubmenuText}>Jobs</Text>
              </Pressable>
            </View>
          </Pressable>
        )}

        {/* Native-mobile only: bottom nav. Narrow-web uses the drawer
            below instead — see <MobileDrawer/> at the end of this view. */}
        {isNative && (
          <>
            <View style={styles.bottomNav}>
              {navItems.map((item) => (
                <AnimatedNavItem
                  key={item.label}
                  item={item}
                  active={isActive(item.activePaths)}
                  type="mobile"
                  badge={item.label === 'Notifications' ? unread : 0}
                  locked={isExpired && item.label !== 'Profile'}
                  // On mobile, the Home tab opens the popup instead of
                  // navigating directly. Other items navigate normally.
                  onPress={
                    item.hasSubmenu
                      ? () => {
                          if (isExpired) { expiredNotice(); return; }
                          setMobileHomeOpen((v) => !v);
                        }
                      : undefined
                  }
                />
              ))}
            </View>
          </>
        )}

        {/* Narrow-web only: hamburger-driven slide-in drawer. Hosts
            the same nav items the wide-web sidebar uses so the
            shrunken-laptop experience matches the desktop one. The
            close-on-route-change effect above keeps it from sticking
            open after a tap navigates away. Native-mobile uses the
            bottom-nav above instead — not touched. */}
        {isNarrowWeb && (
          <MobileDrawer
            visible={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onSignOut={() => signOutAndGo(() => router.replace('/' as any))}
          >
            {navItems.map((item) => {
              // Home gets two indented sub-rows (Businesses + Jobs) in
              // the narrow-web drawer so it matches what the wide-web
              // sidebar exposes via the hover submenu. The rest of the
              // nav items render as plain rows.
              if (item.hasSubmenu) {
                const homeActive = isActive(item.activePaths);
                const businessesActive = pathname.startsWith('/student/businesses');
                const jobsActive = pathname.startsWith('/student/jobs');
                return (
                  <View key={item.label}>
                    <DrawerNavItem
                      label={item.label}
                      icon={item.icon as any}
                      activeIcon={item.activeIcon as any}
                      active={homeActive}
                      locked={isExpired}
                      onClose={() => setDrawerOpen(false)}
                      onPress={() => {
                        if (isExpired) { expiredNotice(); return; }
                        router.push('/student/businesses' as any);
                      }}
                    />
                    {/* Indented sub-rows — same icon palette as the rest
                        of the drawer so they don't read as a different
                        widget. Locked when the account has expired. */}
                    <View style={styles.drawerSubmenuWrap}>
                      <DrawerNavItem
                        label="Businesses"
                        icon="briefcase-outline"
                        activeIcon="briefcase"
                        active={businessesActive}
                        locked={isExpired}
                        onClose={() => setDrawerOpen(false)}
                        onPress={() => {
                          if (isExpired) { expiredNotice(); return; }
                          router.push('/student/businesses' as any);
                        }}
                      />
                      <DrawerNavItem
                        label="Jobs"
                        icon="hammer-outline"
                        activeIcon="hammer"
                        active={jobsActive}
                        locked={isExpired}
                        onClose={() => setDrawerOpen(false)}
                        onPress={() => {
                          if (isExpired) { expiredNotice(); return; }
                          router.push('/student/jobs/home' as any);
                        }}
                      />
                    </View>
                  </View>
                );
              }
              return (
                <DrawerNavItem
                  key={item.label}
                  label={item.label}
                  icon={item.icon as any}
                  activeIcon={item.activeIcon as any}
                  active={isActive(item.activePaths)}
                  badge={item.label === 'Notifications' ? unread : 0}
                  locked={isExpired && item.label !== 'Profile'}
                  onClose={() => setDrawerOpen(false)}
                  onPress={() => {
                    if (isExpired && item.label !== 'Profile') {
                      expiredNotice();
                      return;
                    }
                    router.push(item.path as any);
                  }}
                />
              );
            })}
          </MobileDrawer>
        )}
      </View>
    </SafeAreaView>
  );
}

function AnimatedNavItem({
  item,
  active,
  type,
  badge = 0,
  locked = false,
  onPress: onPressOverride,
}: {
  item: any;
  active: boolean;
  type: 'web' | 'mobile';
  /** Number to render in a small pink pill next to the label. 0 = hidden. */
  badge?: number;
  /** When true, tapping the item shows the expired-account notice instead
   *  of navigating. The item is also dimmed + gets a small lock icon. */
  locked?: boolean;
  /** Override the default navigation behaviour. Used on mobile by the
   *  Home tab so it pops the Businesses/Jobs submenu instead of going
   *  straight to one of them. */
  onPress?: () => void;
}) {
  const progress = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(progress, {
      toValue: active ? 1 : 0,
      useNativeDriver: false,
      friction: 7,
      tension: 80,
    }).start();
  }, [active]);

  const onPress = () => {
    if (locked) { expiredNotice(); return; }
    if (onPressOverride) { onPressOverride(); return; }
    router.push(item.path);
  };

  if (type === 'web') {
    const translateX = progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 6],
    });

    const backgroundColor = progress.interpolate({
      inputRange: [0, 1],
      // Idle: transparent (the rose rail shows through). Active: brand
      // pink fill so the selected tile pops against the darker rose.
      outputRange: ['rgba(255,255,255,0)', '#FF0A6C'],
    });

    const barOpacity = progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 1],
    });

    return (
      <Pressable onPress={onPress}>
        <Animated.View
          style={[
            styles.webItem,
            {
              backgroundColor,
              transform: [{ translateX }],
              opacity: locked ? 0.4 : 1,
            },
          ]}
        >
          <Ionicons
            name={active ? item.activeIcon : item.icon}
            size={20}
            color={active ? '#FFFFFF' : '#7A2645'}
          />

          <Text style={[styles.webItemText, active && styles.webItemTextActive]}>
            {item.label}
          </Text>

          {/* Unread badge — only rendered when caller passes badge > 0,
              i.e. only on the Notifications row. Cap at 99+ so it doesn't
              expand the row when there are a lot. */}
          {badge > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {badge > 99 ? '99+' : badge}
              </Text>
            </View>
          )}

          {locked ? (
            <Ionicons
              name="lock-closed"
              size={12}
              color="rgba(122, 38, 69, 0.55)"
              style={{ marginLeft: badge > 0 ? 4 : 'auto' }}
            />
          ) : null}

          {/* Active-state indicator — small white circle at the END
              (right) of the button, replacing the old left vertical bar.
              Only shown when there's room (no badge, not locked) so it
              doesn't crowd the notifications row. */}
          {!locked && badge === 0 ? (
            <Animated.View style={[styles.activeCircle, { opacity: barOpacity }]} />
          ) : null}
        </Animated.View>
      </Pressable>
    );
  }

  // Quiet bottom-nav animation — the user asked for "no movement, just
  // bright pink". The icon tile fades from a light pink resting fill to
  // brand pink on activation; no scale, no vertical bounce, no
  // active-dot pip under the label. Keeps the row visually settled
  // when the user is tapping rapidly between tabs.
  const backgroundColor = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['#FFF0F6', '#FF0A6C'],
  });

  return (
    <Pressable
      style={[styles.mobileItem, locked && { opacity: 0.4 }]}
      onPress={onPress}
    >
      <Animated.View
        style={[
          styles.iconContainer,
          {
            backgroundColor,
          },
        ]}
      >
        <Ionicons
          name={active ? item.activeIcon : item.icon}
          // Bigger icons (22 ← 18) so the bottom nav reads at a glance.
          // Inactive: deep rose on the pink-light tile; active: white on
          // brand pink.
          size={22}
          color={active ? '#FFFFFF' : '#7A2645'}
        />
        {badge > 0 && (
          <View style={styles.badgeMobile}>
            <Text style={styles.badgeMobileText}>
              {badge > 9 ? '9+' : badge}
            </Text>
          </View>
        )}
      </Animated.View>

      <Text style={[styles.mobileText, active && styles.mobileTextActive]}>
        {item.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  container: { flex: 1, flexDirection: isWeb ? 'row' : 'column' },

  // Narrow-web drawer: thin gutter + spacing for the Businesses / Jobs
  // sub-rows that sit under Home. Indents them visually so they read
  // as children of the Home row above without needing a tree icon.
  drawerSubmenuWrap: {
    marginLeft: 20,
    marginTop: 6,
    marginBottom: 4,
    paddingLeft: 8,
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(122, 38, 69, 0.22)',
    gap: 6,
  },

  // Pink pill badge that sits to the right of "Notifications" in the
  // sidebar when there are unread notifications. Cap visually at 99+.
  badge: {
    marginLeft: 'auto',
    backgroundColor: '#FF0062',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  // Mobile bottom-nav variant: tiny circular badge anchored to the upper
  // right of the icon.
  badgeMobile: {
    position: 'absolute',
    top: -4,
    right: -6,
    backgroundColor: '#FF0062',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeMobileText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },

  sidebar: {
    width: 250,
    // Darker "vintage rose" rail — clearly distinct from the pink page
    // background so the sidebar reads as its own surface and never
    // blends with the content.
    backgroundColor: '#EFBBCC',
    paddingTop: 22,
    paddingHorizontal: 18,
    // Reserve space at the bottom so the sign-out button doesn't sit
    // flush against the viewport edge.
    paddingBottom: 22,
    borderRightWidth: 1,
    borderRightColor: '#D89AAB',
    zIndex: 10,
  },
  // White button with pink contour anchored to the bottom of the
  // sidebar. marginTop:'auto' inside a flex column pushes it to the
  // end regardless of how many nav rows are above.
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

  logoContainer: {
    alignItems: 'center',
    marginBottom: 26,
  },

  logo: {
    // Bigger brand mark — the rose rail can carry it.
    width: 250,
    height: 88,
  },

  webNav: {
    gap: 8,
  },

  webItem: {
    height: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
    // Transparent so the rose backdrop shows through on idle. Subtle
    // white contour keeps each row legible as a button.
    borderWidth: 1,
    borderColor: 'rgba(122, 38, 69, 0.18)',
  },

  // Small circle anchored to the right end of the active nav button —
  // replaces the earlier left vertical bar. marginLeft: 'auto' makes
  // it cling to the trailing edge regardless of label length, and the
  // white fill keeps it readable on top of the pink active background.
  activeCircle: {
    marginLeft: 'auto',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },

  webItemText: {
    fontSize: 14,
    color: '#7A2645',
    fontWeight: '700',
  },

  webItemTextActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },

  // Soft pink container — same family as the rest of the app's
  // pink accents. Stands out clearly against the rose sidebar rail.
  // The submenu now spans the FULL width of its parent (same as the
  // Home button above it) — the previous marginLeft: 34 made it
  // narrower than the button it expanded from, which read as a
  // visual mismatch.
  submenu: {
    marginTop: 6,
    backgroundColor: '#FFF0F6',
    borderRadius: 14,
    padding: 8,
    borderWidth: 1,
    borderColor: '#FFD8E7',
    gap: 6,
  },

  submenuItem: {
    height: 36,
    borderRadius: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },

  submenuItemActive: {
    backgroundColor: '#FF0A6C',
  },

  submenuText: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '700',
  },

  submenuTextActive: {
    color: '#FFFFFF',
  },

  content: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  bottomNav: {
    height: 72,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#ECECF2',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingBottom: 6,
  },

  mobileItem: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },

  // Bumped from 34 → 40 so the (larger) icon inside has comfortable
  // breathing room and the tap target reads as a clear pill instead
  // of a tight square.
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  mobileText: {
    fontSize: 10,
    color: '#9CA3AF',
    fontWeight: '600',
  },

  mobileTextActive: {
    color: '#FF0A6C',
    fontWeight: '700',
  },
  // Small pink pip under the active tab label — visual confirmation
  // of which tab is selected on the bottom nav.
  mobileActiveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FF0A6C',
    marginTop: 3,
  },
  // Rose-pink top bar with the centred pink logo — mirrors the web
  // sidebar's colour family on mobile.
  mobileTopBar: {
    height: 60,
    backgroundColor: '#EFBBCC',
    borderBottomWidth: 1,
    borderBottomColor: '#D89AAB',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  // Narrow-web override — swap the centred-only layout for a
  // hamburger | logo | spacer row so the hamburger has somewhere to
  // sit while the logo stays optically centred. Native-mobile keeps
  // the bare centred layout above (no override applied).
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
  mobileSubmenuBackdrop: {
    position: 'absolute',
    top: 0, bottom: 0, left: 0, right: 0,
    backgroundColor: 'rgba(16,5,37,0.18)',
    zIndex: 20,
    justifyContent: 'flex-end',
  },
  mobileSubmenu: {
    marginBottom: 78, // sits just above the bottom nav
    marginHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 8,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    gap: 4,
  },
  mobileSubmenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 12,
  },
  mobileSubmenuText: {
    color: '#100525',
    fontWeight: '800',
    fontSize: 14,
  },
});