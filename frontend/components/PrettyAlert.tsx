/**
 * PrettyAlert — pink, branded replacement for the bare-bones native
 * `Alert.alert` and `window.alert` popups that congratulate / warn the
 * user across the app.
 *
 * Why it exists:
 *   • Native dialogs ship in OS chrome (white card, system fonts, no
 *     brand identity) which clashes with the pink SkillBridge palette
 *     everywhere else.
 *   • We get one consistent look for "Job posted!", "Application
 *     accepted", "Account expired", etc. — every congratulation /
 *     warning gets the same pink-bordered card with a coloured icon,
 *     bold title and optional pair of action buttons.
 *
 * Usage — import the singleton helper from anywhere:
 *
 *   import { prettyAlert } from '@/components/PrettyAlert';
 *   await prettyAlert({ title: 'Job posted',
 *                       message: "It's live now.",
 *                       kind: 'success' });
 *
 *   const ok = await prettyAlert({ title: 'Cancel job?',
 *                                  message: 'This cannot be undone.',
 *                                  kind: 'warning',
 *                                  confirm: true,
 *                                  okText: 'Cancel job',
 *                                  cancelText: 'Keep job' });
 *   if (ok) { ... }
 *
 * The promise resolves to `true` when the user taps the primary button
 * and `false` when they dismiss / pick the secondary button — same
 * shape as `window.confirm`, so the existing call-sites read naturally.
 *
 * The host `<PrettyAlertHost />` lives at the root of the app
 * (rendered from `app/_layout.tsx`) so any screen can pop the modal
 * without wiring it in itself.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export type PrettyAlertKind = 'info' | 'success' | 'warning' | 'error';

export type PrettyAlertOptions = {
  title: string;
  message?: string;
  /** info (default) / success / warning / error — drives icon + colour. */
  kind?: PrettyAlertKind;
  /** If true, shows a Cancel button next to the primary. Defaults false. */
  confirm?: boolean;
  /** Label on the primary (right) button. Defaults "OK". */
  okText?: string;
  /** Label on the secondary (left) button. Defaults "Cancel". */
  cancelText?: string;
};

type Resolver = (ok: boolean) => void;

type AlertState = (PrettyAlertOptions & { resolve: Resolver }) | null;

/**
 * Tiny pub/sub module — `prettyAlert(opts)` writes into this slot, the
 * host re-renders, the user taps a button, the promise resolves. No
 * context, no provider tree, no risk of "you forgot the provider".
 */
let pendingState: AlertState = null;
let setHostState: ((s: AlertState) => void) | null = null;

export function prettyAlert(opts: PrettyAlertOptions): Promise<boolean> {
  // Defensive fallback — if the host hasn't mounted (very early boot,
  // a test harness, etc.) we fall back to the native dialog so the
  // message still reaches the user.
  if (!setHostState) {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const full = opts.message ? `${opts.title}\n\n${opts.message}` : opts.title;
      const ok = opts.confirm ? window.confirm(full) : (window.alert(full), true);
      return Promise.resolve(ok);
    }
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    pendingState = { ...opts, resolve };
    setHostState!(pendingState);
  });
}

const COLORS: Record<PrettyAlertKind, {
  ring: string;
  iconBg: string;
  iconColor: string;
  icon: keyof typeof Ionicons.glyphMap;
  primary: string;
  accent: string;
}> = {
  info: {
    ring: '#FFD8E7',
    iconBg: '#FFE4F0',
    iconColor: '#FF0A6C',
    icon: 'information-circle',
    primary: '#FF0A6C',
    accent: '#FFF0F6',
  },
  success: {
    ring: '#FFD8E7',
    iconBg: '#FFE4F0',
    iconColor: '#FF0A6C',
    icon: 'checkmark-circle',
    primary: '#FF0A6C',
    accent: '#FFF0F6',
  },
  warning: {
    ring: '#FFE0AA',
    iconBg: '#FFF3CD',
    iconColor: '#B45309',
    icon: 'alert-circle',
    primary: '#FF0A6C',
    accent: '#FFFBEA',
  },
  error: {
    ring: '#FFC8C8',
    iconBg: '#FFE5E5',
    iconColor: '#D80000',
    icon: 'close-circle',
    primary: '#FF0A6C',
    accent: '#FFF0F0',
  },
};

/**
 * Host component — mount ONCE at the root of the app (in `_layout.tsx`).
 * Listens on the module-level subscription slot, renders the modal,
 * resolves the promise on button press.
 */
export function PrettyAlertHost() {
  const [state, setState] = useState<AlertState>(null);
  const visible = !!state;

  useEffect(() => {
    setHostState = setState;
    // If someone called prettyAlert before the host mounted, flush it.
    if (pendingState) setState(pendingState);
    return () => {
      if (setHostState === setState) setHostState = null;
    };
  }, []);

  const scale = useRef(new Animated.Value(0.92)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      scale.setValue(0.92);
      opacity.setValue(0);
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 140,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 8,
          tension: 95,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible]);

  const close = (ok: boolean) => {
    const s = state;
    setState(null);
    pendingState = null;
    if (s) s.resolve(ok);
  };

  if (!visible || !state) return null;

  const colors = COLORS[state.kind ?? 'info'];

  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={() => close(false)}
    >
      <View style={styles.backdrop}>
        {/* Tap the dim to dismiss (treated as Cancel when confirm,
            still treated as "OK" for plain info alerts so behaviour
            matches Alert.alert / window.alert). */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => close(!state.confirm)}
        />

        <Animated.View
          style={[
            styles.card,
            { borderColor: colors.ring, opacity, transform: [{ scale }] },
          ]}
        >
          <View style={[styles.iconHero, { backgroundColor: colors.iconBg }]}>
            <Ionicons
              name={colors.icon}
              size={34}
              color={colors.iconColor}
            />
          </View>

          <Text style={styles.title}>{state.title}</Text>
          {state.message ? (
            <Text style={styles.message}>{state.message}</Text>
          ) : null}

          <View
            style={[
              styles.buttonRow,
              state.confirm ? null : styles.buttonRowSingle,
            ]}
          >
            {state.confirm ? (
              <Pressable
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() => close(false)}
              >
                <Text style={styles.secondaryButtonText}>
                  {state.cancelText ?? 'Cancel'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                // When the alert has no Cancel button (single-button
                // case — e.g. the "Student approved" / "Student
                // rejected" success popup), the primary button drops
                // its `flex: 1` so it doesn't stretch edge-to-edge.
                // Sized to a compact pill that reads as an action,
                // not as a full-width slab, which is what the user
                // asked for.
                !state.confirm && styles.primaryButtonSingle,
                { backgroundColor: colors.primary },
                pressed && { opacity: 0.9 },
              ]}
              onPress={() => close(true)}
            >
              <Text style={styles.primaryButtonText}>
                {state.okText ?? 'OK'}
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingTop: 22,
    paddingBottom: 18,
    paddingHorizontal: 22,
    borderWidth: 1.5,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
    alignItems: 'center',
  },
  iconHero: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    fontSize: 13.5,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 20,
    fontWeight: '600',
    marginBottom: 16,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 6,
  },
  buttonRowSingle: {
    justifyContent: 'center',
  },
  primaryButton: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  // Single-button variant (no Cancel beside it). Cancels the flex:1
  // stretch above, gives the button a compact pill width that sits
  // proportional to the dialog rather than spanning edge-to-edge.
  // The buttonRow already has justifyContent:'center', so the pill
  // lands dead-centre under the message.
  primaryButtonSingle: {
    flex: undefined as any,
    alignSelf: 'center',
    minWidth: 140,
    paddingHorizontal: 28,
    borderRadius: 999,
    height: 42,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: 0.2,
  },
  secondaryButton: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
  },
  secondaryButtonText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: 0.2,
  },
});
