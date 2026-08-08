/**
 * MobileDrawer — shared slide-in side panel used by every role
 * layout's narrow-web / native-mobile chrome.
 *
 * What it does:
 *   • Renders a Modal that slides in from the left over a dimmed scrim.
 *   • Animates the panel + scrim in/out (220ms open / 180ms close).
 *   • Closes on scrim tap, hardware back, or explicit close button.
 *   • Hosts a header (logo + close button), a vertical nav list
 *     (children), and a Sign Out footer.
 *
 * Why a shared component:
 *   • `app/admin/_layout.tsx` already had this pattern but referenced
 *     `width` outside scope (latent bug). Extracting fixes that bug
 *     in one place AND gives the other role layouts a clean way to
 *     get the same drawer chrome without duplicating ~150 lines each.
 *
 * Visual rail matches the wide-web sidebar's `#EFBBCC` rose-pink —
 * desktop and narrow-web share the same brand surface.
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
  /**
   * Label + icon for the action button at the bottom of the drawer.
   * Defaults to "Sign Out" / log-out icon for the logged-in role
   * layouts. The guest layout overrides these to "Back to start" /
   * arrow-back so the row reads correctly for someone who never
   * signed in.
   */
  signOutLabel?: string;
  signOutIcon?: keyof typeof Ionicons.glyphMap;
};

export default function MobileDrawer({
  visible,
  onClose,
  onSignOut,
  children,
  signOutLabel = 'Sign Out',
  signOutIcon = 'log-out-outline',
}: Props) {
  // Comfortable thumbable width on mobile, capped at 320 px on tablets/web.
  // Reads useWindowDimensions HERE — not in the parent — so the value is
  // always in scope (admin's inline drawer had a `width` reference that
  // resolved to nothing; this fixes that latent bug).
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
          pointerEvents={visible ? 'auto' : 'none'}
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
                // Close the drawer first so the close animation starts
                // before the navigation fires — without the tick delay
                // the next screen mounts on top of a half-faded panel.
                onClose();
                setTimeout(onSignOut, 40);
              }}
            >
              <Ionicons name={signOutIcon} size={18} color="#FF0A6C" />
              <Text style={styles.drawerSignOutText}>{signOutLabel}</Text>
            </Pressable>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Shared row used inside the drawer's nav list. Layouts pass these as
 * children to MobileDrawer. The handler closes the drawer first, then
 * defers the route push so the close animation can start visibly.
 */
export function DrawerNavItem({
  label,
  icon,
  activeIcon,
  active,
  badge = 0,
  locked = false,
  onClose,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  badge?: number;
  locked?: boolean;
  onClose: () => void;
  onPress: () => void;
}) {
  const handle = () => {
    onClose();
    setTimeout(onPress, 30);
  };
  return (
    <Pressable
      onPress={handle}
      style={({ pressed }) => [
        styles.drawerItem,
        active && styles.drawerItemActive,
        locked && { opacity: 0.45 },
        pressed && { opacity: 0.85 },
      ]}
    >
      <Ionicons
        name={active ? activeIcon : icon}
        size={22}
        color={active ? '#FFFFFF' : '#7A2645'}
      />
      <Text
        style={[styles.drawerText, active && styles.drawerTextActive]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {badge > 0 ? (
        <View style={styles.drawerBadge}>
          <Text style={styles.drawerBadgeText}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
      {locked ? (
        <Ionicons name="lock-closed" size={14} color="rgba(122, 38, 69, 0.55)" />
      ) : null}
    </Pressable>
  );
}

/**
 * Shared hamburger button — drop into the existing mobile top bar.
 * Carries an optional unread badge that mirrors the layout's count.
 */
export function HamburgerButton({
  onPress,
  badge = 0,
}: {
  onPress: () => void;
  badge?: number;
}) {
  return (
    <Pressable
      style={styles.hamburger}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Open menu"
    >
      <Ionicons name="menu" size={26} color="#FF0A6C" />
      {badge > 0 ? (
        <View style={styles.hamburgerBadge}>
          <Text style={styles.hamburgerBadgeText}>
            {badge > 9 ? '9+' : badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  hamburgerBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },

  drawerRoot: { flex: 1, flexDirection: 'row' },
  drawerScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(16,5,37,0.45)',
  },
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
  drawerLogo: { width: 170, height: 44 },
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
  drawerNavList: { flex: 1, paddingHorizontal: 14, paddingTop: 14, gap: 6 },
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
  drawerItemActive: { backgroundColor: '#FF0A6C', borderColor: '#FF0A6C' },
  drawerText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#7A2645',
  },
  drawerTextActive: { color: '#FFFFFF', fontWeight: '900' },
  drawerBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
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
  drawerSignOutText: { color: '#FF0A6C', fontSize: 14, fontWeight: '900' },
});
