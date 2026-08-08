/**
 * AdminPopup — designed replacement for native `alert()` / `Alert.alert()`
 * used throughout the admin pages.
 *
 * Why this exists:
 *   • Native alerts look out of place against the rest of the admin UI
 *     (especially the pink-accented modals we use elsewhere).
 *   • They can't be styled, can't show icons, can't render multiple lines
 *     cleanly, and the "OK" button can't be themed.
 *
 * Usage — the hook returns a `show()` function plus the JSX you need to
 * mount once at the bottom of your screen. Most pages will look like:
 *
 *   const popup = useAdminPopup();
 *   ...
 *   popup.show({ variant: 'success', title: 'Saved', message: 'Profile updated.' });
 *   ...
 *   return (
 *     <ScrollView>...</ScrollView>
 *     {popup.element}        // ← mount once
 *   );
 *
 * Variants:
 *   • success — green check icon, used after a save/approve/etc.
 *   • error   — red warning icon, used for failed network/validation/etc.
 *   • info    — pink info icon, neutral notice.
 *   • confirm — adds a "Cancel" / "Confirm" pair instead of a single OK button.
 *
 * The component also supports `onClose` per-call so the caller can do
 * follow-up routing (e.g. router.back() after dismissing a success).
 */

import { Ionicons } from '@expo/vector-icons';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const isWeb = Platform.OS === 'web';

export type AdminPopupVariant =
  | 'success'
  | 'error'
  | 'info'
  | 'confirm'
  // No-button "loading" variant. Renders a pink spinner instead of an
  // icon, has no OK / Cancel buttons, and the scrim tap is disabled.
  // Used for "Deleting account…" / "Saving…" — caller dismisses by
  // calling popup.dismiss(true) when the work completes.
  | 'loading';

export type AdminPopupOptions = {
  variant?: AdminPopupVariant;
  title: string;
  message?: string;
  /** Text on the primary button. Defaults vary by variant. */
  confirmText?: string;
  /** For 'confirm' variant only — text on the cancel button. */
  cancelText?: string;
  /** Called when the user dismisses or confirms. Receives `true` for
   *  confirm/OK, `false` for cancel/scrim-tap. */
  onClose?: (confirmed: boolean) => void;
};

type PopupState = AdminPopupOptions | null;

export function useAdminPopup() {
  const [popup, setPopup] = useState<PopupState>(null);

  const show = useCallback((options: AdminPopupOptions) => {
    setPopup(options);
  }, []);

  const dismiss = useCallback(
    (confirmed: boolean) => {
      setPopup((current) => {
        // Defer the onClose callback to the next tick so React has time to
        // unmount the modal before the caller does anything else (e.g.
        // navigates away).
        if (current?.onClose) {
          const cb = current.onClose;
          setTimeout(() => cb(confirmed), 0);
        }
        return null;
      });
    },
    [],
  );

  const element = (
    <AdminPopupView
      visible={popup !== null}
      options={popup ?? { title: '', variant: 'info' }}
      onResolve={dismiss}
    />
  );

  return { show, dismiss, element };
}

function variantStyles(variant: AdminPopupVariant) {
  switch (variant) {
    case 'success':
      return {
        iconName: 'checkmark-circle' as const,
        iconBg: '#E8F9EF',
        iconColor: '#16A34A',
        primaryBg: '#FF0A6C',
      };
    case 'error':
      return {
        iconName: 'alert-circle' as const,
        iconBg: '#FEE2E2',
        iconColor: '#DC2626',
        primaryBg: '#E11D48',
      };
    case 'confirm':
      return {
        iconName: 'help-circle' as const,
        // Stronger pink than the cardAccent strip so the icon box stands
        // out as a foreground element.
        iconBg: '#FFD8E7',
        iconColor: '#FF0A6C',
        primaryBg: '#FF0A6C',
      };
    case 'loading':
      return {
        // Spinner replaces the icon in AdminPopupView when variant is
        // 'loading', so the iconName is unused — kept for type-safety.
        iconName: 'hourglass' as const,
        iconBg: '#FFD8E7',
        iconColor: '#FF0A6C',
        primaryBg: '#FF0A6C',
      };
    case 'info':
    default:
      return {
        iconName: 'information-circle' as const,
        iconBg: '#FFD8E7',
        iconColor: '#FF0A6C',
        primaryBg: '#FF0A6C',
      };
  }
}

function AdminPopupView({
  visible,
  options,
  onResolve,
}: {
  visible: boolean;
  options: AdminPopupOptions;
  onResolve: (confirmed: boolean) => void;
}) {
  const variant: AdminPopupVariant = options.variant ?? 'info';
  const vs = variantStyles(variant);
  const isConfirm = variant === 'confirm';
  const isLoading = variant === 'loading';

  const confirmLabel =
    options.confirmText ?? (isConfirm ? 'Confirm' : 'OK');
  const cancelLabel = options.cancelText ?? 'Cancel';

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      // Loading popups must not be dismissable — the caller is the
      // only thing that can close them (when the async work resolves).
      onRequestClose={() => { if (!isLoading) onResolve(false); }}
    >
      <View style={styles.overlay}>
        {/* Tap-the-scrim-to-dismiss only on info/success/error — for
            confirm AND loading dialogs we require an explicit choice
            from the caller (loading dismisses itself when done). */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => !isConfirm && !isLoading && onResolve(false)}
        />

        <View style={styles.card}>
          {/* Soft pink wash strip across the top of the popup. Gives
              every alert a unified brand-pink crown without overwhelming
              the icon, message, or buttons below. */}
          <View style={styles.cardAccent} pointerEvents="none" />

          <View style={[styles.iconBox, { backgroundColor: vs.iconBg }]}>
            {isLoading ? (
              <ActivityIndicator size="large" color={vs.iconColor} />
            ) : (
              <Ionicons name={vs.iconName} size={36} color={vs.iconColor} />
            )}
          </View>

          <Text style={styles.title}>{options.title}</Text>

          {options.message ? (
            <Text style={styles.message}>{options.message}</Text>
          ) : null}

          {isLoading ? null : isConfirm ? (
            <View style={styles.buttonRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.pressed,
                ]}
                onPress={() => onResolve(false)}
              >
                <Text style={styles.secondaryButtonText}>{cancelLabel}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: vs.primaryBg },
                  pressed && styles.pressed,
                ]}
                onPress={() => onResolve(true)}
              >
                <Text style={styles.primaryButtonText}>{confirmLabel}</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                styles.primaryButtonWide,
                { backgroundColor: vs.primaryBg },
                pressed && styles.pressed,
              ]}
              onPress={() => onResolve(true)}
            >
              <Text style={styles.primaryButtonText}>{confirmLabel}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    // Darker pink-tinted scrim instead of the neutral charcoal — keeps
    // the brand colour even on the dimmed backdrop, makes the white
    // popup pop more.
    backgroundColor: 'rgba(45, 8, 28, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  card: {
    width: '100%',
    // Bumped from 420 → 500 so the OK button (now full-width inside the
    // popup) doesn't look cramped on a wide desktop. Also gives the
    // title + body copy more breathing room.
    maxWidth: 500,
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    padding: isWeb ? 36 : 28,
    paddingTop: isWeb ? 40 : 32, // extra top room for the pink accent strip
    paddingBottom: isWeb ? 32 : 26,
    alignItems: 'center',
    // Pink-tinted contour + glow so the popup reads as "brand chrome"
    // instead of a sterile system dialog.
    borderWidth: 1,
    borderColor: '#FFD8E7',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.22,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 14 },
    elevation: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  // Soft pink wash strip behind the icon — makes the entire popup feel
  // pink without changing the body/content area.
  cardAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 90,
    backgroundColor: '#FFF0F6',
  },
  iconBox: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    // White ring so the icon stays prominent on top of the pink accent
    // strip behind it.
    borderWidth: 4,
    borderColor: '#FFFFFF',
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: 0.2,
  },
  message: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 20,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 6,
  },
  primaryButton: {
    flex: 1,
    // Single-button variant ("OK" after Student approved / rejected)
    // is the most visible CTA on the entire admin flow — bumped to
    // 64 px tall + 20 px font so it reads as a proper button on a
    // wide popup, not a thin pill. Pink-tinted shadow gives it lift
    // off the white card.
    height: 64,
    borderRadius: 18,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  primaryButtonWide: {
    width: '100%',
    flex: undefined,
    marginTop: 6,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  // Secondary now reads as a pink-outline ghost button so the popup is
  // unmistakably brand-pink even on the cancel option. Height matches
  // the primary button (64) so the row reads as a balanced pair on
  // the confirm variant.
  secondaryButton: {
    flex: 1,
    height: 64,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: '#FF0A6C',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
});
