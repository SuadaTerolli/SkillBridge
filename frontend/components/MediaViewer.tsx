/**
 * MediaViewer — shared in-app modal that previews an avatar photo, a
 * document image (e.g. student card), or a PDF (e.g. CV), instead of
 * bouncing the user out of the app to the system browser.
 *
 *  • kind = 'avatar'   → large circular image, optional name caption
 *  • kind = 'image'    → natural-aspect image with a Download button
 *  • kind = 'pdf'      → in-app preview: iframe on web, in-app browser
 *                         (SFSafariViewController / Chrome Custom Tab)
 *                         on native, with a Download/Open button.
 *
 * The download on web triggers a blob download (so the file actually
 * lands in the Downloads folder, instead of opening in a new tab). On
 * native we fall back to WebBrowser.openBrowserAsync which lets the user
 * preview, save, or share the file from inside the app.
 */
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import React, { useEffect, useState } from 'react';

// expo-file-system + expo-sharing are loaded lazily via require() so the
// bundle doesn't fail when those packages haven't been installed yet
// (e.g. fresh checkout, npm install pending). Without this guard the
// app would crash to a blank white screen on every device the moment
// MediaViewer is mounted.
//
// IMPORTANT: in expo-file-system v18+ the default export is the NEW
// sync API (File / Directory / Paths classes). The old
// `documentDirectory`, `writeAsStringAsync`, `downloadAsync` functions
// we rely on here live at `'expo-file-system/legacy'`. We require the
// legacy entrypoint first; if a future Expo release removes it we fall
// back to the default export so the code keeps booting.
let _FileSystem: any | undefined;
let _Sharing: any | undefined;
function loadFileTools() {
  if (_FileSystem === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      _FileSystem = require('expo-file-system/legacy');
    } catch {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require('expo-file-system');
        // Older versions where the legacy fns live on the default export.
        _FileSystem =
          mod && typeof mod.writeAsStringAsync === 'function' ? mod : null;
      } catch {
        _FileSystem = null;
      }
    }
  }
  if (_Sharing === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      _Sharing = require('expo-sharing');
    } catch {
      _Sharing = null;
    }
  }
  return { FileSystem: _FileSystem, Sharing: _Sharing };
}
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

const isWeb = Platform.OS === 'web';
const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const TEXT_DARK = '#100525';

export type MediaKind = 'avatar' | 'image' | 'pdf';

export type MediaViewerProps = {
  /** Whether the modal is open. */
  visible: boolean;
  /** Source URL of the media. */
  url: string | null;
  /** What kind of media is being shown — affects layout + actions. */
  kind: MediaKind;
  /** Short caption shown above the media (e.g. "Profile photo", "CV"). */
  title?: string;
  /** Filename used for the downloaded file. */
  downloadName?: string;
  onClose: () => void;
};

/**
 * Download helper.
 *
 *   • Web — fetch the URL as a blob and synthesise a temporary
 *     <a download> click so the user sees a "Save As" dialog (or the
 *     file just lands in Downloads, depending on the browser).
 *   • Native — write the file to expo-file-system's documentDirectory
 *     with the suggested filename, then call Sharing.shareAsync to pop
 *     the OS share sheet. On iOS the user picks "Save to Files"
 *     (folder picker included) or AirDrop / Mail; on Android the user
 *     picks "Save to..." / "Open with..." / share target.
 *
 * The dataUrl case (`data:application/pdf;base64,…`) is the one that
 * matters for the auth-protected job-history endpoint: the caller
 * fetches the PDF with the JWT, base64-encodes it, and hands the data
 * URL here. We extract the base64 payload + MIME, write the binary to a
 * cache file with the suggestedName, and share that file path.
 */
async function downloadMedia(url: string, suggestedName?: string) {
  // ── Web: blob → <a download> ──
  if (isWeb && typeof window !== 'undefined') {
    try {
      const res = await fetch(url, { credentials: 'omit' });
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download =
        suggestedName || decodeURIComponent(url.split('/').pop() || 'file');
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 500);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    return;
  }

  // ── Native ──
  // Sensible default filename so the share sheet's "Save to Files" lands
  // somewhere identifiable instead of "untitled".
  const filename =
    suggestedName ||
    (() => {
      const tail = url.split('?')[0].split('/').pop() || 'file';
      try { return decodeURIComponent(tail); } catch { return tail; }
    })();

  const { FileSystem, Sharing } = loadFileTools();

  if (FileSystem && Sharing) {
    try {
      // documentDirectory is a writable, sandboxed location on iOS /
      // Android that the OS lets us share OUT of.
      const docDir = FileSystem.documentDirectory as string | undefined;
      // Sanitise the filename so we never write to a sub-path.
      const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const targetPath = (docDir ?? '') + safeName;

      if (url.startsWith('data:')) {
        const comma = url.indexOf(',');
        const payload = url.slice(comma + 1);
        await FileSystem.writeAsStringAsync(targetPath, payload, {
          encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
        });
      } else {
        const { uri } = await FileSystem.downloadAsync(url, targetPath);
        if (!uri) throw new Error('Download returned no URI');
      }

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(targetPath, {
          mimeType: filename.toLowerCase().endsWith('.pdf')
            ? 'application/pdf'
            : undefined,
          dialogTitle: suggestedName ? `Save ${suggestedName}` : 'Save file',
          UTI: filename.toLowerCase().endsWith('.pdf')
            ? 'com.adobe.pdf'
            : undefined,
        });
        return;
      }
    } catch {
      // Fall through to the WebBrowser / Linking fallbacks below.
    }
  }

  // Fallbacks — used when expo-file-system / expo-sharing aren't
  // installed yet (npm install hasn't been run after the dependency
  // bump), or when Sharing.isAvailableAsync() returned false. The
  // in-app browser still gives the user a "share / save" option from
  // the system PDF viewer that opens it.
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    Linking.openURL(url).catch(() => {});
  }
}

export default function MediaViewer({
  visible,
  url,
  kind,
  title,
  downloadName,
  onClose,
}: MediaViewerProps) {
  const { width, height } = useWindowDimensions();
  const [imageLoaded, setImageLoaded] = useState(false);

  // Reset the loading state every time we open a new url.
  useEffect(() => {
    if (visible) setImageLoaded(false);
  }, [visible, url]);

  if (!url) return null;

  // Sized image (so it actually fills usable space — without this on web
  // the modal collapses around a tiny intrinsic image).
  const isAvatar = kind === 'avatar';
  const isPdf = kind === 'pdf';

  // Cap to roughly 80% of the smaller window axis so the image always
  // sits inside the modal with a comfy padding ring around it.
  const target = Math.min(width, height);
  const avatarSize = Math.min(target * 0.7, 420);
  const imageSize = Math.min(target * 0.85, 720);
  // PDF iframe wants more real estate — bigger on web, smaller on phone.
  const pdfWidth = Math.min(width * 0.92, 900);
  const pdfHeight = Math.min(height * 0.78, 900);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        {/* Scrim that closes the viewer when tapped (outside the media). */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        {/* Header: title + close button (top-right). */}
        <View style={styles.headerRow}>
          {title ? (
            <View style={styles.titleChip}>
              <Ionicons
                name={
                  isAvatar
                    ? 'person-circle-outline'
                    : isPdf
                    ? 'document-text-outline'
                    : 'image-outline'
                }
                size={14}
                color={PINK}
              />
              <Text style={styles.titleText}>{title}</Text>
            </View>
          ) : <View />}

          <Pressable
            style={({ pressed }) => [
              styles.closeButton,
              pressed && { opacity: 0.85 },
            ]}
            onPress={onClose}
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* Media body — switches on kind. */}
        <View style={styles.body}>
          {isPdf ? (
            isWeb ? (
              /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
              <View
                style={[
                  styles.pdfBox,
                  { width: pdfWidth, height: pdfHeight },
                ]}
              >
                {/* iframe is web-only; the type cast keeps TS happy in RN. */}
                {React.createElement('iframe' as any, {
                  src: url,
                  style: {
                    width: '100%',
                    height: '100%',
                    border: 'none',
                    borderRadius: 16,
                    backgroundColor: '#FFFFFF',
                  },
                  title: title || 'Document preview',
                })}
              </View>
            ) : (
              /* On native we can't preview a remote PDF inline without a
                 PDF library — offer to open the file in an in-app browser
                 instead. Most users want to save/share it from there. */
              <View style={styles.pdfNativeCard}>
                <View style={styles.pdfNativeIcon}>
                  <Ionicons name="document-text" size={36} color="#FFFFFF" />
                </View>
                <Text style={styles.pdfNativeTitle}>
                  {title || 'Document'}
                </Text>
                <Text style={styles.pdfNativeSub}>
                  Open the file in an in-app browser to preview it.
                  You can save it to your device or share it from there.
                </Text>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={() => downloadMedia(url, downloadName)}
                >
                  <Ionicons name="open-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>Open / Save</Text>
                </Pressable>
              </View>
            )
          ) : isAvatar ? (
            /* Circular avatar viewer — bigger than the inline avatar so the
               user can actually see the photo. */
            <View
              style={[
                styles.avatarFrame,
                {
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarSize / 2,
                },
              ]}
            >
              {!imageLoaded ? (
                <ActivityIndicator size="large" color={PINK} />
              ) : null}
              <Image
                source={{ uri: url }}
                style={{
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarSize / 2,
                  position: 'absolute',
                }}
                resizeMode="cover"
                onLoad={() => setImageLoaded(true)}
              />
            </View>
          ) : (
            /* Generic image (student card, document photo). Natural aspect
               ratio fit inside a rounded white frame. */
            <View
              style={[
                styles.imageFrame,
                { width: imageSize, maxHeight: imageSize },
              ]}
            >
              {!imageLoaded ? (
                <ActivityIndicator size="large" color={PINK} />
              ) : null}
              <Image
                source={{ uri: url }}
                style={{
                  width: imageSize,
                  height: imageSize,
                  borderRadius: 16,
                }}
                resizeMode="contain"
                onLoad={() => setImageLoaded(true)}
              />
            </View>
          )}
        </View>

        {/* Bottom actions — only for non-avatar kinds. The avatar viewer is
            purely "look at the photo bigger", no download needed. */}
        {!isAvatar ? (
          <View style={styles.actionsRow}>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && { opacity: 0.9 },
              ]}
              onPress={onClose}
            >
              <Text style={styles.secondaryButtonText}>Close</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && { opacity: 0.9 },
              ]}
              onPress={() => downloadMedia(url, downloadName)}
            >
              <Ionicons
                name={isPdf ? 'download-outline' : 'download-outline'}
                size={15}
                color="#FFFFFF"
              />
              <Text style={styles.primaryButtonText}>
                {isWeb ? 'Download' : 'Open / Save'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(8, 2, 22, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 16,
  },

  /* ── Header ── */
  headerRow: {
    width: '100%',
    maxWidth: 920,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  titleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.95)',
  },
  titleText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 12,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* ── Body ── */
  body: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarFrame: {
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 4,
    borderColor: '#FFFFFF',
  },
  imageFrame: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },

  pdfBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
  },
  pdfNativeCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  pdfNativeIcon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  pdfNativeTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  pdfNativeSub: {
    fontSize: 12.5,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
    fontWeight: '600',
    marginBottom: 8,
  },

  /* ── Bottom actions ── */
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    maxWidth: 480,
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
    fontWeight: '900',
    fontSize: 13,
  },
  secondaryButton: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
  },

  /* Unused style kept for parity with PINK_LIGHT usage if we extend. */
  _pinkLight: { backgroundColor: PINK_LIGHT },
});

/** Bare helper exported so non-viewer call-sites can trigger the same
 *  download flow (e.g. the "Download job history PDF" button on the
 *  business / student profile pages). */
export { downloadMedia };
