import { Ionicons } from '@expo/vector-icons';
import { router, Slot, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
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
import MobileDrawer, {
  DrawerNavItem,
  HamburgerButton,
} from '@/components/MobileDrawer';
const isWeb = Platform.OS === 'web';

const navItems = [
  {
    label: 'Welcome',
    icon: 'home-outline',
    activeIcon: 'home',
    path: '/guest',
  },
  {
    label: 'Businesses',
    icon: 'business-outline',
    activeIcon: 'business',
    path: '/guest/businesses',
  },
  {
    label: 'Search',
    icon: 'search-outline',
    activeIcon: 'search',
    path: '/guest/search',
  },
  {
    label: 'Sign in',
    icon: 'log-in-outline',
    activeIcon: 'log-in',
    path: '/auth/sign-in',
  },
] as const;

export default function GuestLayout() {
  const pathname = usePathname();
  // `useMobileChrome` — true on native, and on web when viewport is
  // narrower than 900 px. Switches sidebar → top bar + (drawer or
  // bottom nav, see below).
  const { width } = useWindowDimensions();
  const useMobileChrome = !isWeb || width < 900;
  // Narrow-web (a phone-sized browser window on a desktop) vs true
  // native-mobile. Both flow through `useMobileChrome`, but we split
  // them so narrow-web swaps the bottom-nav for a hamburger-driven
  // drawer (matching student / business / admin chrome) while leaving
  // native mobile's bottom-nav UX completely untouched.
  const isNarrowWeb = isWeb && width < 900;
  const isNative = !isWeb;
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close the narrow-web drawer whenever the route changes so it
  // doesn't sit open on top of the new page.
  useEffect(() => {
    if (drawerOpen) setDrawerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const checkActive = (path: string) => {
    if (path === '/guest') {
      return pathname === '/guest' || pathname === '/guest/';
    }

    return pathname.startsWith(path);
  };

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
                />
              ))}
            </View>

            {/* "Back to start" — gives the guest a way to return to the
                public landing/welcome page (with the Sign Up / Sign In /
                Continue as Guest options). The user explicitly asked for
                this; otherwise the only way out of guest mode was via the
                "Sign in" tab. */}
            <Pressable
              style={styles.backToStart}
              onPress={() => router.replace('/')}
            >
              <Ionicons name="arrow-back-outline" size={18} color="#FF0A6C" />
              <Text style={styles.backToStartText}>Back to start</Text>
            </Pressable>
          </View>
        )}

        {/* Mobile top bar — rose pink strip with the centred logo,
            mirroring the web sidebar's brand chrome. On narrow web we
            also dock a hamburger button on the left so the user can
            open the same drawer the other roles use. */}
        {useMobileChrome && (
          <View style={[styles.mobileTopBar, isNarrowWeb && styles.mobileTopBarWithHamburger]}>
            {isNarrowWeb ? (
              <HamburgerButton onPress={() => setDrawerOpen(true)} />
            ) : null}
            <Image
              source={require('@/assets/images/skillbridge-logo-pink.png')}
              style={styles.mobileTopLogo}
              resizeMode="contain"
            />
            {/* Symmetry spacer so the logo stays centred under the
                hamburger button on narrow web. */}
            {isNarrowWeb ? <View style={styles.hamburgerSpacer} /> : null}
          </View>
        )}

        <View style={styles.content}>
          <Slot />
        </View>

        {/* Bottom nav is ONLY for true native mobile now. Narrow web
            uses the slide-in drawer below — matches the chrome every
            other role layout uses on narrow viewports and means the
            sign-in button on the welcome page doesn't have to fight a
            fixed-height bottom bar for vertical space. */}
        {useMobileChrome && isNative && (
          <View style={styles.bottomNav}>
            {navItems.map((item) => (
              <MobileNavItem
                key={item.label}
                item={item}
                active={checkActive(item.path)}
              />
            ))}
          </View>
        )}

        {/* Narrow-web drawer — only mounted when `isNarrowWeb`. The
            `useEffect` above closes it on route changes so a tap that
            navigates doesn't leave the drawer hovering on the next
            page. Native mobile keeps the bottom-nav above — untouched. */}
        {isNarrowWeb && (
          <MobileDrawer
            visible={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            // Guests don't have a session, so the bottom button takes
            // them back to the public landing page — mirroring the
            // wide-web sidebar's "Back to start" pill. We override the
            // default "Sign Out" label/icon for that reason.
            onSignOut={() => router.replace('/' as any)}
            signOutLabel="Back to start"
            signOutIcon="arrow-back-outline"
          >
            {navItems.map((item) => (
              <DrawerNavItem
                key={item.label}
                label={item.label}
                icon={item.icon as any}
                activeIcon={item.activeIcon as any}
                active={checkActive(item.path)}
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
}: {
  item: {
    label: string;
    icon: any;
    activeIcon: any;
    path: string;
  };
  active: boolean;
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
    // Idle: transparent (rose rail shows through). Active: brand
    // pink fill so the selected tile pops against the darker backdrop.
    outputRange: ['rgba(255,255,255,0)', '#FF0A6C'],
  });

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 7],
  });

  return (
    <Pressable onPress={() => router.push(item.path as any)}>
      <Animated.View
        style={[
          styles.navItem,
          {
            backgroundColor,
            transform: [{ translateX }],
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

        {active && <View style={styles.activeDot} />}
      </Animated.View>
    </Pressable>
  );
}

function MobileNavItem({
  item,
  active,
}: {
  item: {
    label: string;
    icon: any;
    activeIcon: any;
    path: string;
  };
  active: boolean;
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
    outputRange: ['#FFFFFF', '#FF0A6C'],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -5],
  });

  return (
    <Pressable
      style={styles.mobileItem}
      onPress={() => router.push(item.path as any)}
    >
      <Animated.View
        style={[
          styles.mobileIconBox,
          {
            backgroundColor,
            transform: [{ translateY }],
          },
        ]}
      >
        <Ionicons
          name={active ? item.activeIcon : item.icon}
          size={20}
          color={active ? '#FFFFFF' : '#9CA3AF'}
        />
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
    // Darker "vintage rose" rail — same family as every other sidebar
    // in the app, all sharing the new deeper pink.
    backgroundColor: '#EFBBCC',
    paddingTop: 22,
    paddingHorizontal: 18,
    paddingBottom: 22,
    borderRightWidth: 1,
    borderRightColor: '#D89AAB',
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

  // Anchored to the bottom of the sidebar via marginTop:'auto' so it
  // mirrors the sign-out button on the logged-in user sidebars.
  backToStart: {
    marginTop: 'auto',
    height: 46,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    backgroundColor: '#FFFFFF',
  },
  backToStartText: {
    fontSize: 13,
    color: '#FF0A6C',
    fontWeight: '900',
  },

  navItem: {
    height: 48,
    borderRadius: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    position: 'relative',
    // Subtle white contour on the rose rail. The fill is set by the
    // animated backgroundColor above so we don't set a static one
    // here.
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

  // Rose-pink mobile top bar with the centred logo.
  mobileTopBar: {
    height: 60,
    backgroundColor: '#EFBBCC',
    borderBottomWidth: 1,
    borderBottomColor: '#D89AAB',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  // Narrow-web variant — hamburger on the left, logo centred. flexbox
  // row + space-between so the spacer on the right keeps the logo
  // visually centred no matter how wide the hamburger button ends up.
  mobileTopBarWithHamburger: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  hamburgerSpacer: {
    // Same width as the hamburger button (44 from MobileDrawer styles)
    // so the logo sits dead-centre between them.
    width: 44,
    height: 44,
  },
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

  mobileIconBox: {
    width: 38,
    height: 38,
    borderRadius: 14,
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
});