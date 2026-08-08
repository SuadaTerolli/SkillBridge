import { API_BASE_URL, getAccessToken } from './api';
import { supabase } from './supabase';

/**
 * Server-side upload helper. POSTs the bytes to the backend's
 * `/api/uploads/{bucket}` route, which streams the file into Supabase
 * Storage using the project's service-role key — so it bypasses every
 * RLS policy on `storage.objects`.
 *
 * Used by the edit-profile and signup flows to dodge "new row violates
 * row-level security policy" errors when the bucket has a policy that
 * was tuned for one role (students) but rejects another (other_user).
 *
 * Throws if the user is not signed in, the request fails, or the
 * backend doesn't return a URL.
 *
 * Returns the public URL of the uploaded file.
 */
export async function uploadViaBackend(opts: {
  bucket: 'avatars' | 'cvs' | 'logos' | 'student-cards';
  file: Blob | Uint8Array;
  filename: string;
  mimeType: string;
}): Promise<string> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('You must be signed in to upload files.');
  }
  // Build a Blob so FormData treats it as a file part with a proper
  // filename + content type. Both web File and Uint8Array work.
  const blob =
    opts.file instanceof Blob
      ? opts.file
      : new Blob([opts.file], { type: opts.mimeType });
  const form = new FormData();
  // Spring expects the part to be named "file" — see UploadController.
  form.append('file', blob as any, opts.filename);

  const res = await fetch(`${API_BASE_URL}/api/uploads/${opts.bucket}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      // DO NOT set Content-Type manually — the browser / RN fetch impl
      // appends the multipart boundary automatically. Setting it by
      // hand drops the boundary and Spring 400s with "Required part
      // 'file' is not present".
    },
    body: form as any,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      detail = j?.message || j?.error || detail;
    } catch {
      try {
        detail = (await res.text()) || detail;
      } catch { /* keep status */ }
    }
    throw new Error(`Upload failed: ${detail}`);
  }
  const data = (await res.json()) as { url?: string };
  if (!data?.url) {
    throw new Error('Upload succeeded but the server did not return a URL.');
  }
  return data.url;
}

/**
 * The shape of pending files saved alongside the registration form.
 *
 * Each entry was produced by `prepareFileForUpload` (see this file) and is
 * either a real File / Blob (web) or a `{ uri, mimeType, name }` triplet
 * (native, after expo-image-picker / expo-document-picker).
 */
export type PendingFile = {
  /** Bucket name in Supabase Storage. */
  bucket: 'student-cards' | 'cvs' | 'avatars' | 'logos';
  /** Field on the registration request body the resulting URL maps to. */
  field: 'studentCardUrl' | 'cvUrl' | 'avatarUrl' | 'logoUrl';
  /** File name (only used to derive an extension). */
  name: string;
  /** MIME type, e.g. "image/jpeg" or "application/pdf". */
  mimeType: string;
  /** A base64-encoded representation of the file body. */
  base64: string;
};

/**
 * Build a PendingFile from a web File. Reads the file as base64 inside the
 * browser and stores it next to the registration form so it survives the
 * email-confirmation round trip.
 */
export async function prepareWebFile(
  file: File,
  bucket: PendingFile['bucket'],
  field: PendingFile['field'],
): Promise<PendingFile> {
  const buffer = await file.arrayBuffer();
  return {
    bucket,
    field,
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    base64: arrayBufferToBase64(buffer),
  };
}

/**
 * Convert an ArrayBuffer to base64 (browser-safe).
 *
 * Encodes in 32 KB chunks rather than appending one character at a time.
 * For multi-MB files (CV PDFs, student-card photos) the per-byte
 * concatenation form was both extremely slow on web and could blow the
 * argument-length limit when later joined via String.fromCharCode.apply.
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (typeof btoa !== 'undefined') {
    let binary = '';
    const CHUNK = 0x8000; // 32 KB — safely under the apply()-args limit.
    for (let i = 0; i < bytes.byteLength; i += CHUNK) {
      const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.byteLength));
      // String.fromCharCode is variadic; .apply lets us hand it a typed array.
      binary += String.fromCharCode.apply(null, Array.from(slice));
    }
    return btoa(binary);
  }
  // Fallback for native — Buffer is not always available.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Buf = (globalThis as any).Buffer;
  if (Buf) return Buf.from(buffer).toString('base64');
  throw new Error('No base64 encoder available on this platform');
}

/** Convert base64 back to a Uint8Array we can hand to Supabase Storage. */
function base64ToUint8Array(b64: string): Uint8Array {
  if (typeof atob !== 'undefined') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const Buf = (globalThis as any).Buffer;
  if (Buf) return new Uint8Array(Buf.from(b64, 'base64'));
  throw new Error('No base64 decoder available on this platform');
}

/**
 * Walk the pending registration's `pendingFiles` array, upload each file to
 * Supabase Storage under a path scoped to the user, and return a
 * `{ studentCardUrl, cvUrl, ... }` object suitable for merging back into the
 * registration body.
 *
 * If a file fails to upload we skip it — the registration still completes;
 * the URL field just stays null and the user can re-upload from settings later.
 */
export async function uploadPendingFiles(
  userId: string,
  pending: { pendingFiles?: PendingFile[] } | undefined | null,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const files = pending?.pendingFiles;
  if (!files || files.length === 0) return out;

  for (const f of files) {
    try {
      const ext = inferExtension(f.name, f.mimeType);
      const path = `${userId}/${Date.now()}-${randomSuffix()}${ext}`;
      const bytes = base64ToUint8Array(f.base64);

      const { error } = await supabase.storage
        .from(f.bucket)
        .upload(path, bytes, {
          contentType: f.mimeType,
          upsert: false,
        });
      if (error) {
        console.warn('Storage upload failed for', f.field, error.message);
        continue;
      }
      const { data } = supabase.storage.from(f.bucket).getPublicUrl(path);
      out[f.field] = data.publicUrl;
    } catch (err) {
      console.warn('Storage upload threw for', f.field, err);
    }
  }
  return out;
}

function inferExtension(name: string, mimeType: string) {
  const m = name.match(/\.[a-zA-Z0-9]{1,5}$/);
  if (m) return m[0].toLowerCase();
  if (mimeType === 'application/pdf') return '.pdf';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') return '.jpg';
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return '.docx';
  if (mimeType === 'application/msword') return '.doc';
  return '';
}

function randomSuffix() {
  return Math.random().toString(36).slice(2, 10);
}
