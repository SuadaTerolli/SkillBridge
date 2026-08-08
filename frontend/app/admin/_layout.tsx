import { Ionicons } from '@expo/vector-icons';
import { router, Slot, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
    Animated,
    Easing,
    Image,
    Modal,
    Platform,
    Pressable,
    SafeAreaView,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';

import {
    AdminAuthProvider,
    AdminPermission,
    useAdminAuth,
} from '@/lib/adminAuth';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import {
  getCachedPendingApprovals,
  getCachedPendingSkills,
  getCachedUnreadCount,
  onUnreadChanged,
  publishPendingApprovals,
  publishPendingSkills,
  publishUnreadCount,
} from '@/lib/notificationsBus';
import { signOutAndGo, supabase } from '@/lib/supabase';
const isWeb = Platform.OS === 'web';

type NavItem = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  path: string;
  /** Permission required to actually use this section. Omit for always-open
   *  items like Dashboard / Users / Notifications / Profile. */
  permission?: AdminPermission;
  /**
   * Which live-count to render as a pink pill next to the label. The
   * layout polls the matching endpoint on a timer AND subscribes to
   * the notifications bus so the badge updates the moment a row is
   * approved / rejected / deleted from any open admin screen.
   *   • 'unread'              — /api/notifications/unread-count
   *   • 'pending-approvals'   — /api/admin/pending-students.length
   *   • 'pending-skills'      — /api/admin/skills/pending.length
   */
  badgeKind?: 'unread' | 'pending-approvals' | 'pending-skills';
};

const navItems: NavItem[] = [
  { label: 'Dashboard', icon: 'grid-outline', activeIcon: 'grid', path: '/admin' },
  { label: 'Users', icon: 'people-outline', activeIcon: 'people', path: '/admin/users' },
  { label: 'Pending Approvals', icon: 'time-outline', activeIcon: 'time', path: '/admin/pending-approvals', permission: 'APPROVE_STUDENTS', badgeKind: 'pending-approvals' },
  { label: 'Pending Skills', icon: 'ribbon-outline', activeIcon: 'ribbon', path: '/admin/pending-skills', permission: 'MANAGE_SKILLS', badgeKind: 'pending-skills' },
  { label: 'Statistics', icon: 'bar-chart-outline', activeIcon: 'bar-chart', path: '/admin/statistics', permission: 'VIEW_STATISTICS' },
  { label: 'Reports', icon: 'alert-circle-outline', activeIcon: 'alert-circle', path: '/admin/reports', permission: 'MANAGE_REPORTS' },
  { label: 'Notifications', icon: 'notifications-outline', activeIcon: 'notifications', path: '/admin/notifications', badgeKind: 'unread' },
  { label: 'My Profile', icon: 'person-circle-outline', activeIcon: 'person-circle', path: '/admin/me' },
  { label: 'Admin Settings', icon: 'settings-outline', activeIcon: 'settings', path: '/admin/settings', permission: 'MANAGE_ADMIN_PERMISSIONS' },
];

export default function AdminLayout() {
  return (
    <AdminAuthProvider>
      <AdminShell />
    </AdminAuthProvider>
  );
}

function AdminShell() {
  const pathname = usePathname();
  // `useMobileChrome` — true on native, and on web when viewport
  // is narrower than 900 px. Switches sidebar → top bar + bottom nav.
  const { width } = useWindowDimensions();
  const useMobileChrome = !isWeb || width < 900;
  const { has, loading } = useAdminAuth();
  // Seed each badge from the shared cache so the sidebar paints with
  // the right number INSTANTLY on first render — no flash of "0"
  // while the layout's own fetch round-trips.
  const [unread, setUnread] = useState<number>(() => getCachedUnreadCount() ?? 0);
  const [pendingApprovals, setPendingApprovals] = useState<number>(
    () => getCachedPendingApprovals() ?? 0,
  );
  const [pendingSkills, setPendingSkills] = useState<number>(
    () => getCachedPendingSkills() ?? 0,
  );
  const [collapsed, setCollapsed] = useState(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
    try {
      return window.localStorage?.getItem('admin-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });

  // Mobile drawer open/closed state. We use a Modal + animated translateX
  // so the slide-in feels native and the rest of the page becomes inert
  // (no taps leak through the scrim) while it's open.
  const [drawerOpen, setDrawerOpen] = useState(false);

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          window.localStorage?.setItem(
            'admin-sidebar-collapsed',
            next ? '1' : '0',
          );
        } catch { /* ignore */ }
      }
      return next;
    });
  };

  const checkActive = (path: string) => {
    if (path === '/admin') return pathname === '/admin';
    return pathname.startsWith(path);
  };

  const signOut = () => {
    // Optimistic — navigate first, run signOut in background so the
    // admin isn't staring at the sidebar during Supabase's network
    // round-trip.
    signOutAndGo(() => router.replace('/' as any));
  };

  // Stash `has` in a ref so the effect below can read the current
  // value WITHOUT having `has` in its dependency array. The
  // AdminAuthProvider returns a fresh `has` function on every render
  // (it doesn't memoize), so depending on it directly caused the
  // effect to re-run on every render — which retriggered loadAll →
  // setState → render → re-run, hammering the backend with the
  // three count fetches in a tight loop and freezing the admin UI
  // ("each page takes forever to load"). The ref keeps the latest
  // permission check available without restarting the effect.
  const hasRef = useRef(has);
  useEffect(() => { hasRef.current = has; }, [has]);

  useEffect(() => {
    if (loading) return;
    let cancelled = false;

    // One bag of fetches — runs on mount and on a 30 s timer.
    //
    // IMPORTANT: do NOT call any publishX() helpers from this loop.
    // Those emit on the notifications bus, the bus fires the listener
    // below, the listener used to call loadAll() again, and that
    // produced a tight render → fetch → publish → listener → fetch
    // loop that froze every admin page (the bug the user reported).
    // The layout owns these three counts and writes them straight to
    // local state; OTHER screens (pending-approvals / pending-skills /
    // notifications pages) are responsible for publishing fresh
    // values to the bus when they mutate their own lists, and the
    // listener below adopts them — no fetch needed.
    const loadAll = async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const authHeader = { Authorization: `Bearer ${token}` };
        const canApprove = hasRef.current('APPROVE_STUDENTS');
        const canSkills  = hasRef.current('MANAGE_SKILLS');

        // (1) Unread notifications count.
        try {
          const res = await fetch(
            `${API_BASE_URL}/api/notifications/unread-count`,
            { headers: authHeader },
          );
          if (res.ok) {
            const json = await res.json();
            const n = typeof json?.count === 'number'
              ? json.count
              : typeof json?.unreadCount === 'number'
              ? json.unreadCount
              : 0;
            if (!cancelled) setUnread(n);
          }
        } catch { /* keep stale */ }

        // (2) Pending student approvals — gated on APPROVE_STUDENTS.
        if (canApprove) {
          try {
            const res = await fetch(
              `${API_BASE_URL}/api/admin/pending-students`,
              { headers: authHeader },
            );
            if (res.ok) {
              const rows = await res.json();
              const n = Array.isArray(rows) ? rows.length : 0;
              if (!cancelled) setPendingApprovals(n);
            }
          } catch { /* keep stale */ }
        }

        // (3) Pending skills — gated on MANAGE_SKILLS.
        if (canSkills) {
          try {
            const res = await fetch(
              `${API_BASE_URL}/api/admin/skills/pending`,
              { headers: authHeader },
            );
            if (res.ok) {
              const rows = await res.json();
              const n = Array.isArray(rows) ? rows.length : 0;
              if (!cancelled) setPendingSkills(n);
            }
          } catch { /* keep stale */ }
        }
      } catch { /* ignore — keep stale counts */ }
    };

    loadAll();
    const t = setInterval(loadAll, 30_000);

    // Bus listener — fires when any OTHER screen calls publishUnread
    // Count / publishPendingApprovals / publishPendingSkills, OR the
    // bare emitUnreadChanged (notification toggle, etc.). We do two
    // things:
    //   1. Adopt whatever cached value the publisher already wrote,
    //      so the badge updates within the same paint with no flicker.
    //   2. Re-run loadAll() to reconcile against the server. This is
    //      now safe because loadAll() no longer publishes to the bus
    //      (it just calls setState), so it can't re-trigger this
    //      listener — no recursion, no fetch loop.
    const unsubscribe = onUnreadChanged(() => {
      const u = getCachedUnreadCount();
      if (u != null) setUnread(u);
      const a = getCachedPendingApprovals();
      if (a != null) setPendingApprovals(a);
      const s = getCachedPendingSkills();
      if (s != null) setPendingSkills(s);
      loadAll();
    });
    return () => { cancelled = true; clearInterval(t); unsubscribe(); };
    // IMPORTANT: only `loading` is in the dep list. `has` is read via
    // hasRef.current above so a fresh function identity from
    // AdminAuthProvider doesn't restart the effect on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Auto-close the drawer whenever the user navigates. Without this, the
  // drawer would stay overlaid on top of the freshly-mounted page.
  useEffect(() => {
    if (drawerOpen) setDrawerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const badgeFor = (item: NavItem): number => {
    switch (item.badgeKind) {
      case 'unread':            return unread;
      case 'pending-approvals': return pendingApprovals;
      case 'pending-skills':    return pendingSkills;
      default:                  return 0;
    }
  };

  const renderNavItems = (
    Component: typeof NavItem | typeof DrawerNavItem,
    extraPropsByItem?: (item: NavItem) => Record<string, any>,
  ) =>
    navItems.map((item) => (
      <Component
        key={item.label}
        item={item}
        active={checkActive(item.path)}
        allowed={item.permission ? has(item.permission) : true}
        badge={badgeFor(item)}
        collapsed={collapsed}
        {...(extraPropsByItem ? extraPropsByItem(item) : {})}
      />
    ));

  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.container, { flexDirection: useMobileChrome ? 'column' : 'row' }]}>
        {!useMobileChrome && (
          <View style={[styles.sidebar, collapsed && styles.sidebarCollapsed]}>
            <Pressable
              style={[
                styles.collapseToggle,
                collapsed && styles.collapseToggleCollapsed,
              ]}
              onPress={toggleSidebar}
              accessibilityLabel={
                collapsed ? 'Expand sidebar' : 'Collapse sidebar'
              }
            >
              <Ionicons
                name={collapsed ? 'menu' : 'chevron-back'}
                size={18}
                color="#FF0A6C"
              />
            </Pressable>

            {collapsed ? (
              // Collapsed: smaller "SB" monogram, sized to match the
              // nav buttons below so the rail reads as one column of
              // equal-height pills.
              <View style={styles.logoMark}>
                <Text style={styles.logoMarkText}>SB</Text>
              </View>
            ) : (
              <Image
                source={require('@/assets/images/skillbridge-logo-pink.png')}
                style={styles.logo}
                resizeMode="contain"
              />
            )}

            <View style={styles.navList}>
              {renderNavItems(NavItem)}
            </View>

            <Pressable
              style={[
                styles.signOutButton,
                collapsed && styles.signOutButtonCollapsed,
              ]}
              onPress={signOut}
            >
              <Ionicons name="log-out-outline" size={18} color="#FF0A6C" />
              {!collapsed ? (
                <Text style={styles.signOutText}>Sign Out</Text>
              ) : null}
            </Pressable>
          </View>
        )}

        {/* Mobile top bar — hamburger + brand mark + (optional) unread
            count. Tapping the hamburger opens the drawer. */}
        {useMobileChrome && (
          <View style={styles.mobileTopBar}>
            <Pressable
              style={styles.hamburger}
              onPress={() => setDrawerOpen(true)}
              accessibilityLabel="Open menu"
            >
              <Ionicons name="menu" size={26} color="#FF0A6C" />
              {unread > 0 ? (
                <View style={styles.hamburgerBadge}>
                  <Text style={styles.hamburgerBadgeText}>
                    {unread > 9 ? '9+' : unread}
                  </Text>
                </View>
              ) : null}
            </Pressable>
            <Image
              source={require('@/assets/images/skillbridge-logo-pink.png')}
              style={styles.mobileTopLogo}
              resizeMode="contain"
            />
            {/* Right-side spacer so the logo is properly centered. Must NOT
                use the hamburger style — that one has the pink background
                meant for the actual button, and would show as a stray pink
                square in the corner. */}
            <View style={styles.hamburgerSpacer} />
          </View>
        )}

        <View style={styles.content}>
          <Slot />
        </View>

        {/* Mobile drawer — Modal + animated slide-in. Renders the same nav
            items as the web sidebar but as a tall vertical column. The
            scrim closes the drawer on tap. */}
        {useMobileChrome && (
          <MobileDrawer
            visible={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onSignOut={signOut}
          >
            {renderNavItems(DrawerNavItem, () => ({
              onClose: () => setDrawerOpen(false),
            }))}
          </MobileDrawer>
        )}
      </View>
    </SafeAreaView>
  );
}

function noAccess() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(
      "You don't have permission for this section. Contact the super admin to request access.",
    );
  }
}

function NavItem({
  item,
  active,
  allowed,
  badge,
  collapsed,
}: {
  item: NavItem;
  active: boolean;
  allowed: boolean;
  badge: number;
  collapsed?: boolean;
}) {
  const anim = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: active ? 1 : 0,
      useNativeDriver: false,
      friction: 7,
      tension: 90,
    }).start();
  }, [active, anim]);

  const backgroundColor = anim.interpolate({
    inputRange: [0, 1],
    // Idle: fully transparent so the rose rail shows through. Active:
    // brand pink so the selected nav tile pops against the darker
    // backdrop with a clear contrast jump.
    outputRange: ['rgba(255,255,255,0)', '#FF0A6C'],
  });

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, collapsed ? 0 : 7],
  });

  const onPress = () => {
    if (!allowed) {
      noAccess();
      return;
    }
    router.push(item.path as any);
  };

  return (
    <Pressable
      onPress={onPress}
      {...(collapsed ? ({ accessibilityLabel: item.label, title: item.label } as any) : {})}
    >
      <Animated.View
        style={[
          styles.navItem,
          collapsed && styles.navItemCollapsed,
          {
            backgroundColor,
            transform: [{ translateX }],
            opacity: allowed ? 1 : 0.45,
          },
        ]}
      >
        <Ionicons
          name={active ? item.activeIcon : item.icon}
          size={22}
          // Deep rose on the cameo-pink rail for idle, white on the
          // brand-pink fill when active. The colour swap keeps the
          // active item clearly distinguished without losing contrast.
          color={active ? '#FFFFFF' : '#7A2645'}
        />

        {!collapsed ? (
          <Text
            style={[styles.navText, active && styles.navTextActive]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
        ) : null}

        {badge > 0 ? (
          <View style={[styles.badge, collapsed && styles.badgeCollapsed]}>
            <Text style={styles.badgeText}>
              {collapsed ? (badge > 9 ? '9+' : badge) : (badge > 99 ? '99+' : badge)}
            </Text>
          </View>
        ) : null}

        {active && !collapsed && <View style={styles.activeDot} />}

        {!allowed && !collapsed ? (
          <Ionicons
            name="lock-closed"
            size={12}
            color="rgba(122, 38, 69, 0.55)"
            style={styles.lockIcon}
          />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/** Drawer-style nav row used on mobile. Larger touch target, full-width,
 *  bullet-on-active. */
function DrawerNavItem({
  item,
  active,
  allowed,
  badge,
  onClose,
}: {
  item: NavItem;
  active: boolean;
  allowed: boolean;
  badge: number;
  collapsed?: boolean;
  onClose: () => void;
}) {
  const onPress = () => {
    if (!allowed) {
      noAccess();
      return;
    }
    onClose();
    // Defer the navigation a tick so the drawer's close animation can
    // start before the new screen mounts. Without this the screen pops in
    // on top of a half-faded drawer on slower devices.
    setTimeout(() => router.push(item.path as any), 30);
  };

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.drawerItem,
        active && styles.drawerItemActive,
        !allowed && { opacity: 0.45 },
        pressed && { opacity: 0.85 },
      ]}
    >
      <Ionicons
        name={active ? item.activeIcon : item.icon}
        size={22}
        // Idle icons: deep rose to match the dark-rose text on the
        // pink rail. Active: white on the brand-pink fill.
        color={active ? '#FFFFFF' : '#7A2645'}
      />
      <Text
        style={[styles.drawerText, active && styles.drawerTextActive]}
        numberOfLines={1}
      >
        {item.label}
      </Text>
      {badge > 0 ? (
        <View style={styles.drawerBadge}>
          <Text style={styles.drawerBadgeText}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
      {!allowed ? (
        <Ionicons name="lock-closed" size={14} color="rgba(122, 38, 69, 0.55)" />
      ) : null}
    </Pressable>
  );
}

/** Mobile slide-in drawer. Hosts the nav list + sign-out at the bottom.
 *  Uses a Modal so taps on the scrim close it and the drawer floats above
 *  the underlying content. */
function MobileDrawer({
  visible,
  onClose,
  onSignOut,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  // Drawer width: comfortable thumbable column, but never wider than 84%
  // of the viewport on small phones.
  //
  // NOTE: previously this read `width` from the surrounding closure, but
  // MobileDrawer is a top-level component — not nested inside AdminShell —
  // so `width` was undefined at runtime. That blew up with
  //     ReferenceError: Can't find variable: width
  // the very first time the admin layout tried to render its mobile
  // chrome (on native, and on a narrow web window), which is exactly the
  // path the user hits right after admin sign-in. Read viewport width
  // from React Native's hook here so the component is self-contained.
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(320, Math.floor(width * 0.84));

  const translateX = useRef(new Animated.Value(-drawerWidth)).current;
  const scrimOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.timing(translateX, {
          toValue: 0,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(scrimOpacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translateX, {
          toValue: -drawerWidth,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(scrimOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, drawerWidth, translateX, scrimOpacity]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.drawerRoot}>
        <Animated.View
          style={[styles.drawerScrim, { opacity: scrimOpacity }]}
        >
          <Pressable
            style={{ flex: 1 }}
            onPress={onClose}
            accessibilityLabel="Close menu"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.drawerPanel,
            { width: drawerWidth, transform: [{ translateX }] },
          ]}
        >
          <SafeAreaView style={{ flex: 1 }}>
            <View style={styles.drawerHeader}>
              <Image
                source={require('@/assets/images/skillbridge-logo-pink.png')}
                style={styles.drawerLogo}
                resizeMode="contain"
              />
              <Pressable
                style={styles.drawerClose}
                onPress={onClose}
                accessibilityLabel="Close menu"
              >
                <Ionicons name="close" size={22} color="#FF0A6C" />
              </Pressable>
            </View>

            <View style={styles.drawerNavList}>
              {children}
            </View>

            <Pressable
              style={styles.drawerSignOut}
              onPress={() => {
                onClose();
                setTimeout(onSignOut, 40);
              }}
            >
              <Ionicons name="log-out-outline" size={18} color="#FF0A6C" />
              <Text style={styles.drawerSignOutText}>Sign Out</Text>
            </Pressable>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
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
  // Was 255 — bumped to 290 so the "Pending Approvals" + unread-dot badge
  // never wraps onto a second line at the default font size.
  sidebar: {
    width: 290,
    // Darker "vintage rose" — clearly distinct from the page background
    // (#FFF7FB) so the rail reads as its own surface and never blends
    // with the content. Pink-family hue keeps it inside the design
    // system, just deeper than every other pink shade we use.
    backgroundColor: '#EFBBCC',
    paddingTop: 18,
    paddingHorizontal: 18,
    borderRightWidth: 1,
    borderRightColor: '#D89AAB',
  },
  sidebarCollapsed: {
    width: 78,
    paddingHorizontal: 10,
  },
  collapseToggle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFE9F2',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-end',
    marginBottom: 12,
  },
  collapseToggleCollapsed: {
    alignSelf: 'center',
  },
  logo: {
    // Bumped again — bigger brand mark now that the sidebar carries
    // a darker, more confident colour. White-tinted logo art reads
    // cleanly against the rose backdrop.
    width: 260,
    height: 90,
    alignSelf: 'center',
    marginBottom: 22,
  },
  logoMark: {
    // Sized to match the collapsed nav buttons below so the rail
    // reads as one tight column of equal-height pills.
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  logoMarkText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 0.5,
  },
  navList: {
    gap: 8,
  },
  navItem: {
    height: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    position: 'relative',
    // Transparent fill so the rose rail shows through on idle. Subtle
    // white border keeps each row legible as a button. Active state
    // overrides both via the animated backgroundColor in NavItem.
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(122, 38, 69, 0.18)',
  },
  navItemCollapsed: {
    height: 48,
    width: 48,
    paddingHorizontal: 0,
    alignSelf: 'center',
    justifyContent: 'center',
    gap: 0,
  },
  navText: {
    flex: 1,
    fontSize: 14,
    color: '#7A2645',
    fontWeight: '700',
  },
  navTextActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    marginLeft: 4,
  },
  content: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  /* ─── Mobile top bar ─────────────────────────────────────────────── */
  // Rose-pink strip matching the student / business / guest layouts so
  // earlier white bar made admin feel like a different app.
  mobileTopBar: {
    height: 60,
    backgroundColor: '#EFBBCC',
    borderBottomWidth: 1,
    borderBottomColor: '#D89AAB',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // White hamburger button so it reads clearly against the rose-pink
  // top bar. Pink icon stays inside.
  hamburger: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D89AAB',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  // Transparent same-size box used on the right side of the top bar so
  // the logo stays optically centered. Visual-spacer only.
  hamburgerSpacer: {
    width: 44,
    height: 44,
  },
  hamburgerBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hamburgerBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  mobileTopLogo: {
    width: 120,
    height: 36,
  },

  /* ─── Mobile drawer ──────────────────────────────────────────────── */
  drawerRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  drawerScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(16,5,37,0.45)',
  },
  // Rose-pink drawer panel matching the web sidebar's #EFBBCC rail so
  // the mobile drawer is the same brand surface as the desktop sidebar.
  drawerPanel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#EFBBCC',
    borderRightWidth: 1,
    borderRightColor: '#D89AAB',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 4, height: 0 },
    elevation: 10,
  },
  // Header with centred logo + close button on the right.
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#D89AAB',
    position: 'relative',
  },
  // Larger logo so it has presence in the centre of the drawer.
  drawerLogo: {
    width: 170,
    height: 44,
  },
  // Close button is now absolutely positioned to the right so the
  // logo can sit perfectly centred in the header.
  drawerClose: {
    position: 'absolute',
    right: 14,
    top: '50%',
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D89AAB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerNavList: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 6,
  },
  // Drawer rows on the rose-pink rail. Idle: dark-rose text on the
  // rose backdrop with a subtle white-tinted contour (matches the web
  // sidebar's navItem). Active: solid brand pink fill + white text.
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(122, 38, 69, 0.18)',
  },
  drawerItemActive: {
    backgroundColor: '#FF0A6C',
    borderColor: '#FF0A6C',
  },
  drawerText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    // Same dark-rose as the web sidebar's idle nav text.
    color: '#7A2645',
  },
  drawerTextActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  drawerBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  // White button with pink contour on the rose backdrop — same
  // pattern the web sidebar uses at its bottom.
  drawerSignOut: {
    margin: 18,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  drawerSignOutText: {
    color: '#FF0A6C',
    fontSize: 14,
    fontWeight: '900',
  },

  /* ─── Sidebar bottom ─────────────────────────────────────────────── */
  signOutButton: {
    marginTop: 'auto',
    marginBottom: 22,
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
  signOutButtonCollapsed: {
    width: 46,
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 0,
    alignSelf: 'center',
  },
  signOutText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 13,
  },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCollapsed: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  lockIcon: {
    marginLeft: 4,
  },
});
