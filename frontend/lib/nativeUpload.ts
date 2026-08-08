/**
 * Native-side helper for "tap a card → pick an image → upload it to a
 * Supabase Storage bucket → return the public URL".
 *
 * The signup form already uses components/FilePicker for student card +
 * CV uploads; the edit-profile pages on the other hand use a simpler
 * inline pattern (logoInputRef on web). On native, those inline pickers
 * never opened anything — this helper closes that gap.
 *
 * Returns the public URL on success and null on cancellation / failure.
 * Caller is expected to show feedback via Alert.
 */

// expo-file-system v18 split the legacy synchronous API out — base64
// reads of local files live behind the `/legacy` import path.
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export async function pickAndUploadImage(opts: {
  /** Supabase Storage bucket to upload into, e.g. 'avatars'. */
  bucket: 'avatars' | 'logos' | 'student-cards';
  /** UUID of the signed-in user — used to scope the storage path. */
  userId: string;
  /** Filename suffix so multiple uploads from the same user don't clash. */
  filenameTag?: string;
}): Promise<string | null> {
  if (Platform.OS === 'web') {
    // Web has its own dedicated <input type="file"> path in each page; this
    // helper is only useful on native. Returning null lets the caller fall
    // back to the existing web flow without an error.
    return null;
  }

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new Error('Permission to access photos was denied.');
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions?.Images ?? 'images',
    base64: false,
    quality: 0.85,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const uri = asset.uri;
  const mimeType = asset.mimeType ?? 'image/jpeg';
  const ext = uri.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.jpg';

  const tag = opts.filenameTag ?? 'upload';
  const path = `${opts.userId}/${Date.now()}-${tag}${ext}`;

  // Read the file off disk and upload the raw bytes — Supabase Storage's
  // upload() accepts ArrayBuffer / Uint8Array which is the shape we get
  // after decoding the base64 payload.
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);

  const { error: upErr } = await supabase.storage
    .from(opts.bucket)
    .upload(path, bytes, {
      contentType: mimeType,
      upsert: false,
    });
  if (upErr) {
    throw new Error(upErr.message || 'Upload failed.');
  }
  const { data } = supabase.storage.from(opts.bucket).getPublicUrl(path);
  return data.publicUrl;
}

/** Browser-style base64 → Uint8Array, also works in React Native (Hermes). */
function base64ToUint8Array(b64: string): Uint8Array {
  if (typeof atob !== 'undefined') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const Buf = (globalThis as any).Buffer;
  if (Buf) return new Uint8Array(Buf.from(b64, 'base64'));
  throw new Error('No base64 decoder available on this platform.');
}

/**
 * Open the system DocumentPicker on native so the user can choose a PDF
 * from Files / iCloud Drive / Google Drive / Downloads etc., upload it
 * to the given Supabase Storage bucket, and return the public URL.
 *
 * Web returns null — every web upload point already has its own
 * `<input type="file">` flow, so the caller falls back to that path.
 *
 * Limits:
 *   • Only `application/pdf` is accepted.
 *   • Max 8 MB to match the web-side limit in the edit-profile pages.
 *
 * The caller should set its "uploading" spinner BEFORE awaiting this
 * and clear it in a `finally` — the picker itself shows the OS dialog
 * for a beat before we even start the upload.
 */
export async function pickAndUploadPdf(opts: {
  bucket: 'cvs';
  userId: string;
  /** Filename suffix so multiple uploads from the same user don't clash. */
  filenameTag?: string;
}): Promise<string | null> {
  if (Platform.OS === 'web') return null;

  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }
  const asset = result.assets[0];
  if ((asset.size ?? 0) > 8 * 1024 * 1024) {
    throw new Error('PDF is too large (max 8 MB).');
  }
  if (asset.mimeType && asset.mimeType !== 'application/pdf') {
    throw new Error('Please pick a PDF file.');
  }

  const base64 = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);

  const tag = opts.filenameTag ?? 'cv';
  const path = `${opts.userId}/${Date.now()}-${tag}.pdf`;

  const { error: upErr } = await supabase.storage
    .from(opts.bucket)
    .upload(path, bytes, {
      contentType: 'application/pdf',
      upsert: false,
    });
  if (upErr) {
    throw new Error(upErr.message || 'Upload failed.');
  }
  const { data } = supabase.storage.from(opts.bucket).getPublicUrl(path);
  return data.publicUrl;
}

/**
 * "Save / share" a PDF on native by writing the bytes to a real on-disk
 * file in the app's cache directory then handing it to the system share
 * sheet via expo-sharing. The share sheet lets the user save the file
 * to Files (iOS) / Downloads (Android), AirDrop / send it to another
 * app, or rename it before saving — which is what the user asked for
 * ("let them choose where and with which name to save it").
 *
 * Returns:
 *   • true when the share sheet was presented (we never block on the
 *     actual save — the OS handles that and we don't get told whether
 *     the user picked Save or Cancel).
 *   • false if the platform doesn't support sharing (very old Android
 *     emulator) — caller should fall back to opening the URL in a
 *     browser tab.
 *
 * Web callers should never reach this — they already use the <a download>
 * trick. If they do (e.g. shared code), we return false so the caller
 * can no-op.
 */
export async function saveAndSharePdf(opts: {
  /** Raw PDF bytes (e.g. from a `fetch().then(r => r.blob())` round trip). */
  bytes: Uint8Array;
  /** Default filename suggested in the share sheet. */
  filename: string;
}): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const safeName = opts.filename.endsWith('.pdf')
    ? opts.filename
    : `${opts.filename}.pdf`;
  // FileSystem.cacheDirectory is always writable on iOS + Android.
  const dir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
  if (!dir) throw new Error('No writable directory on this device.');
  const path = `${dir}${safeName}`;
  const base64 = uint8ArrayToBase64(opts.bytes);
  await FileSystem.writeAsStringAsync(path, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const available = await Sharing.isAvailableAsync();
  if (!available) return false;
  await Sharing.shareAsync(path, {
    mimeType: 'application/pdf',
    dialogTitle: 'Save PDF',
    UTI: 'com.adobe.pdf',
  });
  return true;
}

/** Inverse of base64ToUint8Array — handy for writing fetched bytes back
 *  to disk via expo-file-system, which only knows how to write base64. */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof btoa !== 'undefined') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  const Buf = (globalThis as any).Buffer;
  if (Buf) return Buf.from(bytes).toString('base64');
  throw new Error('No base64 encoder available on this platform.');
}
