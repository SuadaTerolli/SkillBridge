import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert as RNAlert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import CountryField from '../../components/CountryField';
import CityField from '../../components/CityField';
import { COUNTRIES } from '../../lib/countries';
import { prettyAlert, type PrettyAlertKind } from '../../components/PrettyAlert';
import DateOfBirthField from '../../components/DateOfBirthField';
import PhoneField, {
  combinePhone,
  validatePhoneForCountry,
} from '../../components/PhoneField';

/** Local Alert shim — see student/edit-profile for the rationale. */
function inferKind(title: string): PrettyAlertKind {
  const t = (title || '').toLowerCase();
  if (t.includes('success') || t.includes('saved') || t.includes('updated')) return 'success';
  if (t.includes('error') || t.includes('fail') || t.includes('could not') || t.includes('couldn')) return 'error';
  if (t.includes('miss') || t.includes('bad') || t.includes('required') || t.includes('please') || t.includes('too ')) return 'warning';
  return 'info';
}
const Alert = {
  alert: (title: string, message?: string, buttons?: any) => {
    if (Array.isArray(buttons) && buttons.length > 0) {
      RNAlert.alert(title, message, buttons);
      return;
    }
    void prettyAlert({ title, message, kind: inferKind(title) });
  },
};

/** `notify(msg)` — same wrapper as the student edit-profile uses,
 *  routes every bare alert site through the branded pink prettyAlert
 *  host so nothing on this page surfaces as a native white popup. */
function notify(message: any, kind: PrettyAlertKind = 'info') {
  const msg = String(message ?? '');
  const m = msg.toLowerCase();
  let resolvedKind: PrettyAlertKind = kind;
  let title = 'Notice';
  if (m.includes('saved') || m.includes('updated') || m.includes('success') || m.includes('deleted')) {
    resolvedKind = 'success'; title = 'Done';
  } else if (m.includes('could not') || m.includes("couldn'") || m.includes('fail') || m.includes('wrong') || m.includes('incorrect') || m.includes('error')) {
    resolvedKind = 'error'; title = 'Something went wrong';
  } else if (m.includes('must be') || m.includes('please') || m.includes('required') || m.includes('too large') || m.includes('too small') || m.includes("don't match") || m.includes('different')) {
    resolvedKind = 'warning'; title = 'Heads up';
  }
  if (kind !== 'info') resolvedKind = kind;
  void prettyAlert({ title, message: msg, kind: resolvedKind });
}
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { signOutAndGo, supabase } from '@/lib/supabase';
import { uploadViaBackend } from '@/lib/uploads';
import {
  capitalizeName,
  checkAddressLine,
  checkDateOfBirth,
  checkName,
  checkPassword,
  checkWorkExperience,
  dobToIso,
  firstError,
} from '@/lib/validation';

const GENDER_OPTIONS = ['Male', 'Female', 'Other', 'Prefer not to say'];

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

/**
 * Convert an ISO date string ("YYYY-MM-DD" — what the backend stores)
 * to the DD/MM/YYYY format the DateOfBirthField component expects.
 * Already-DD/MM/YYYY strings pass through. Blank / invalid stays blank
 * so the field renders the placeholder. Mirrors the helper used on the
 * student edit-profile page.
 */
function isoToDob(value: string | null | undefined): string {
  if (!value) return '';
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(value);
}

/**
 * Split a canonical "+CCNNNNN" phone number into { callingCode, digits }
 * pair so we can drive the split PhoneField. Returns blanks when the
 * value doesn't start with a "+" so the field shows a placeholder until
 * the user picks a country.
 */
function splitPhone(stored: string | null | undefined, fallbackCC?: string):
  { callingCode: string; digits: string }
{
  const raw = String(stored ?? '').trim();
  if (!raw) return { callingCode: fallbackCC ?? '', digits: '' };
  if (raw.startsWith('+')) {
    // Best-effort: longest matching calling code wins. Calling codes
    // are 1–4 digits long; iterate longest→shortest so "+1242" picks
    // the Bahamas (1242) over the US (1).
    const digitsOnly = raw.slice(1).replace(/\D/g, '');
    const candidates = COUNTRIES
      .map((c) => c.callingCode)
      .filter((c): c is string => typeof c === 'string' && c.length > 0)
      .sort((a, b) => b.length - a.length);
    for (const cc of candidates) {
      if (digitsOnly.startsWith(cc)) {
        return { callingCode: cc, digits: digitsOnly.slice(cc.length) };
      }
    }
    return { callingCode: '', digits: digitsOnly };
  }
  // Legacy: stored without the "+". Treat the whole thing as local digits.
  return { callingCode: fallbackCC ?? '', digits: raw.replace(/\D/g, '') };
}

/**
 * Decode a base64 string into a Uint8Array. Used by the avatar / CV
 * upload paths on native (expo-file-system gives us the bytes as
 * base64) before we hand them to uploadViaBackend. Works on web
 * (atob) and Hermes (Buffer) without pulling a polyfill.
 */
function base64ToBytes(b64: string): Uint8Array {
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

type OtherUserProfile = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  occupation: string;
  workExperienceYears: number | null;
  city: string;
  country: string;
  address: string;
  bio: string | null;
  cvUrl: string | null;
};

type Skill = {
  id: number;
  name: string;
};

type PendingSkill = {
  id: number;
  name: string;
  status: string;
};

type Subscription = {
  id: string;
  planType: string;
  amount: number;
  currency: string;
  status: string;
  paymentProvider: string;
  currentPeriodEnd: string;
  isExpired: boolean;
};

export default function EditOtherUserProfileScreen() {
  // Narrow-web only — same reason as student/edit-profile: the
  // Privacy + Notification cards were being capped at 49.5% via
  // `sectionHalf`, which on a phone-sized browser window left a chunk
  // of empty space to the right of each card. We override below so
  // both cards run full-width on narrow web, matching every other
  // Section above. Wide web and native are unchanged.
  const { width: viewportWidth } = useWindowDimensions();
  const isNarrowWeb = isWeb && viewportWidth < 900;

  const [profile, setProfile] = useState<OtherUserProfile | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [pendingSkills, setPendingSkills] = useState<PendingSkill[]>([]);
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);

  const [skillSearch, setSkillSearch] = useState('');
  const [newSkill, setNewSkill] = useState('');

  const [hideGuests, setHideGuests] = useState(false);
  const [hideStudents, setHideStudents] = useState(false);
  const [hideOtherUsers, setHideOtherUsers] = useState(false);
  const [inApp, setInApp] = useState(true);
  const [push, setPush] = useState(true);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Phone is stored canonical ("+CCNNNNN") on the backend but the
  // PhoneField needs the calling code (without "+") and the digit
  // body separately, with a matching ISO country code for validation.
  // We pre-seed all three from the loaded profile (and re-seed when the
  // user picks a new country below) so the field renders the right
  // prefix chip without the user having to retype anything.
  const [phoneCountryCode, setPhoneCountryCode] = useState<string>('');
  const [phoneCallingCode, setPhoneCallingCode] = useState<string>('');
  const [phoneDigits, setPhoneDigits] = useState<string>('');

  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState('');

  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // CV upload + AI generation state — mirrors the student edit-profile
  // page so both worker roles share the same "upload a PDF or have the
  // AI write one from your profile" flow.
  const [cvUploading, setCvUploading] = useState(false);
  const cvInputRef = useRef<HTMLInputElement | null>(null);
  const [aiCvOpen, setAiCvOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);

  // Tap-to-upload CV PDF.
  //
  // Previously this went straight to Supabase Storage from the client,
  // which made the upload fail with "new row violates row-level security
  // policy" for non-student users whenever the bucket's RLS policy was
  // tuned for a single role. We now route the upload through the
  // backend (`/api/uploads/cvs`) — that endpoint uses the project's
  // service-role key and bypasses RLS, so any signed-in user can
  // upload regardless of which row-level policy is configured.
  const onPickCv = async () => {
    if (!profile) return;
    if (Platform.OS === 'web') {
      cvInputRef.current?.click();
      return;
    }
    try {
      setCvUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        RNAlert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      // Pick the PDF locally; do NOT upload via the client-side
      // Supabase Storage SDK (RLS pitfall above). Instead read the
      // bytes and POST them to the backend upload helper.
      const DocumentPicker = await import('expo-document-picker');
      const FileSystem = await import('expo-file-system/legacy');
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }
      const asset = result.assets[0];
      if ((asset.size ?? 0) > 8 * 1024 * 1024) {
        notify('PDF is too large (max 8 MB).');
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      // Native btoa works once expo-image-picker / hermes initialise the
      // global; if it doesn't, fall back to Buffer.
      const bytes = base64ToBytes(base64);
      const url = await uploadViaBackend({
        bucket: 'cvs',
        file: bytes,
        filename: `${Date.now()}-cv.pdf`,
        mimeType: 'application/pdf',
      });
      setProfile({ ...profile, cvUrl: url });
    } catch (err: any) {
      RNAlert.alert(
        "Couldn't upload CV",
        err?.message || 'Try again in a moment.',
      );
    } finally {
      setCvUploading(false);
    }
  };

  const handleCvChange = async (e: any) => {
    const file: File | undefined = e?.target?.files?.[0];
    if (!file || !profile) return;
    if (file.size > 8 * 1024 * 1024) {
      notify('CV must be 8 MB or smaller.');
      return;
    }
    if (file.type !== 'application/pdf') {
      notify('CV must be a PDF file.');
      return;
    }
    try {
      setCvUploading(true);
      // Backend route bypasses Supabase Storage RLS — see comment on
      // onPickCv above.
      const url = await uploadViaBackend({
        bucket: 'cvs',
        file,
        filename: file.name || `${Date.now()}-cv.pdf`,
        mimeType: 'application/pdf',
      });
      setProfile({ ...profile, cvUrl: url });
    } catch (err: any) {
      notify(err?.message || 'Upload failed. Please try again.');
    } finally {
      setCvUploading(false);
      if (cvInputRef.current) cvInputRef.current.value = '';
    }
  };

  const generateCvWithAi = async () => {
    if (!profile) return;
    try {
      setAiGenerating(true);
      const token = await getAccessToken();
      if (!token) {
        notify('Please sign in again and retry.');
        return;
      }
      const res = await fetch(`${API_BASE_URL}/api/cv/generate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt: aiPrompt.trim() }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try { detail = JSON.parse(txt).message || detail; } catch { /* keep */ }
        throw new Error(detail);
      }
      const data: { url?: string } = await res.json();
      if (!data?.url) throw new Error('Backend returned no CV URL.');
      setProfile({ ...profile, cvUrl: data.url });
      setAiCvOpen(false);
      setAiPrompt('');
    } catch (err: any) {
      notify(err?.message || 'Could not generate CV. Please try again.');
    } finally {
      setAiGenerating(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const getToken = async () => getAccessToken();

  const authHeaders = async (): Promise<Record<string, string>> => {
    const token = await getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const loadData = async () => {
    try {
      setLoading(true);
      setError('');

      const token = await getToken();

      if (!token) {
        setError('Please sign in to edit your profile.');
        return;
      }

      const headers = { Authorization: `Bearer ${token}` };

      const profileRes = await fetch(`${API_URL}/api/other-users/me`, {
        headers,
      });

      if (!profileRes.ok) throw new Error();

      const profileData: OtherUserProfile = await profileRes.json();
      setProfile(profileData);

      // Seed the split PhoneField from the canonical stored value.
      // If the user already has a country saved, prefer that country's
      // calling code as a fallback in case the stored phone is missing
      // a "+" prefix.
      const fallbackCountry = COUNTRIES.find(
        (c) => c.name === (profileData.country || '').trim(),
      );
      const split = splitPhone(profileData.phone, fallbackCountry?.callingCode);
      setPhoneDigits(split.digits);
      setPhoneCallingCode(split.callingCode || (fallbackCountry?.callingCode ?? ''));
      // Find the country whose calling code matches what we parsed,
      // otherwise fall back to the address country so validation still
      // has something sensible to work with.
      const cc = COUNTRIES.find((c) => c.callingCode === split.callingCode)
        ?? fallbackCountry;
      setPhoneCountryCode(cc?.cca2 ?? '');

      const skillsRes = await fetch(`${API_URL}/api/other-users/me/skills`, {
        headers,
      });

      if (skillsRes.ok) {
        setSkills(await skillsRes.json());
      }

      const allSkillsRes = await fetch(`${API_URL}/api/skills`);

      if (allSkillsRes.ok) {
        setAllSkills(await allSkillsRes.json());
      }

      const subscriptionRes = await fetch(`${API_URL}/api/subscriptions/me`, {
        headers,
      });

      if (subscriptionRes.ok) {
        setSubscription(await subscriptionRes.json());
      }

      // Pending submissions this user is still waiting on (status =
      // PENDING). Approved skills resurface in `skills` via user_skills;
      // rejected rows simply disappear, which matches the "rejected →
      // deletes from account" expectation.
      try {
        const pendingRes = await fetch(`${API_URL}/api/skills/my/pending`, {
          headers,
        });
        if (pendingRes.ok) {
          setPendingSkills(await pendingRes.json());
        } else {
          setPendingSkills([]);
        }
      } catch {
        setPendingSkills([]);
      }

      // Load profile visibility (privacy toggles).
      try {
        const visRes = await fetch(`${API_URL}/api/other-users/me/visibility`, {
          headers,
        });
        if (visRes.ok) {
          const v = await visRes.json();
          setHideGuests(!!v.hiddenFromGuests);
          setHideStudents(!!v.hiddenFromStudents);
          setHideOtherUsers(!!v.hiddenFromOtherUsers);
        }
      } catch { /* no row yet */ }

      // Load notification preferences.
      try {
        const prefsRes = await fetch(`${API_URL}/api/notifications/preferences`, {
          headers,
        });
        if (prefsRes.ok) {
          const prefs = await prefsRes.json();
          if (Array.isArray(prefs) && prefs.length > 0) {
            setInApp(prefs.every((p: any) => p.inAppEnabled !== false));
            setPush(prefs.every((p: any) => p.pushEnabled !== false));
          }
        }
      } catch { /* no prefs yet */ }
    } catch {
      setError('Could not load edit profile.');
    } finally {
      setLoading(false);
    }
  };

  // Optimistic sign-out — navigates immediately, clears the local
  // session synchronously, invalidates on the server in the
  // background. Same pattern the sidebar sign-out uses everywhere
  // else in the app.
  const handleSignOut = () => {
    signOutAndGo(() => router.replace('/' as any));
  };

  // Tap-to-upload avatar.
  //
  // Routes through the backend `/api/uploads/avatars` endpoint (which
  // uses the service-role key) so we never hit the Supabase Storage
  // RLS check that was blocking non-student accounts with the
  // "new row violates row-level security policy" error.
  const onPickAvatar = async () => {
    if (isWeb) {
      avatarInputRef.current?.click();
      return;
    }
    if (!profile) return;
    try {
      setAvatarUploading(true);
      const ImagePicker = await import('expo-image-picker');
      const FileSystem = await import('expo-file-system/legacy');
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow photo access to upload a profile photo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: (ImagePicker as any).MediaTypeOptions?.Images ?? 'images',
        base64: false,
        quality: 0.85,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }
      const asset = result.assets[0];
      const mime = asset.mimeType ?? 'image/jpeg';
      const ext = asset.uri.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.jpg';
      const base64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const bytes = base64ToBytes(base64);
      const url = await uploadViaBackend({
        bucket: 'avatars',
        file: bytes,
        filename: `${Date.now()}-avatar${ext}`,
        mimeType: mime,
      });
      setProfile({ ...profile, avatarUrl: url });
    } catch (err: any) {
      Alert.alert('Upload failed', err?.message ?? 'Please try again.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleAvatarChange = async (e: any) => {
    const file: File | undefined = e?.target?.files?.[0];
    if (!file || !profile) return;
    if (file.size > 8 * 1024 * 1024) {
      notify('Photo must be 8 MB or smaller.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      notify('Photo must be a PNG or JPG image.');
      return;
    }
    try {
      setAvatarUploading(true);
      const ext = file.name.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.png';
      const url = await uploadViaBackend({
        bucket: 'avatars',
        file,
        filename: file.name || `${Date.now()}-avatar${ext}`,
        mimeType: file.type || 'image/png',
      });
      setProfile({ ...profile, avatarUrl: url });
    } catch (err: any) {
      notify(err?.message || 'Upload failed. Please try again.');
    } finally {
      setAvatarUploading(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const updateField = (field: keyof OtherUserProfile, value: string) => {
    if (!profile) return;

    if (field === 'workExperienceYears') {
      setProfile({
        ...profile,
        workExperienceYears: value ? Number(value) : null,
      });
      return;
    }

    // Auto-capitalize name fields as the user types.
    const normalized =
      field === 'firstName' || field === 'lastName'
        ? capitalizeName(value)
        : value;
    setProfile({ ...profile, [field]: normalized });
  };

  const saveChanges = async () => {
    if (!profile) return;

    // Same validation rules as the signup form, so an edit can never
    // produce a row the signup form wouldn't have accepted. Previously
    // every field was wrapped in a `profile.X ? checker(...) : null`
    // truthy-guard — that quietly let users save an empty city /
    // country / DOB / address (because `null` short-circuits the
    // checker and `firstError` skips nulls). Removing the guards
    // matches signup, which makes these fields required.
    const err = firstError([
      checkName(profile.firstName, 'First name'),
      checkName(profile.lastName, 'Last name'),
      // Occupation now uses the same checkAddressLine (length 2-200)
      // that signup uses, instead of the bare "is it non-empty"
      // check. Same rule, both sides.
      checkAddressLine(profile.occupation || '', 'Occupation'),
      checkDateOfBirth(profile.dateOfBirth || '', false),
      checkAddressLine(profile.city || '', 'City'),
      profile.country && profile.country.trim()
        ? checkAddressLine(profile.country, 'Country')
        : 'Please pick your country from the list.',
      checkAddressLine(profile.address || '', 'Address'),
      profile.workExperienceYears != null
        ? checkWorkExperience(String(profile.workExperienceYears))
        : null,
      // Phone is optional, but if typed it must validate against the
      // selected country — matches the signup form exactly.
      validatePhoneForCountry(
        phoneDigits,
        phoneCallingCode,
        phoneCountryCode,
        true,
      ),
    ]);
    if (err) {
      notify(err);
      return;
    }

    try {
      setSaving(true);

      const headers = await authHeaders();

      const body = {
        firstName: profile.firstName,
        lastName: profile.lastName,
        // Canonical "+CCNNNNN" — same shape the signup form sends.
        // Empty digits → null so we don't store a bare "+355" with no
        // local number behind it.
        phone: phoneDigits.trim()
          ? combinePhone(phoneCallingCode, phoneDigits)
          : null,
        // Always send ISO to the backend — see student/edit-profile for why.
        dateOfBirth: dobToIso(profile.dateOfBirth),
        gender: profile.gender,
        occupation: profile.occupation,
        workExperienceYears: profile.workExperienceYears,
        city: profile.city,
        country: profile.country,
        address: profile.address,
        bio: profile.bio,
        cvUrl: profile.cvUrl,
        avatarUrl: profile.avatarUrl,
      };

      const res = await fetch(`${API_URL}/api/other-users/me`, {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) throw new Error();

      // Save privacy + notification preferences alongside the main save.
      try { await saveVisibility(); } catch { /* non-blocking */ }
      try { await saveNotificationPrefs(); } catch { /* non-blocking */ }

      notify('Profile saved successfully.');
    } catch {
      notify('Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  const saveNotificationPrefs = async () => {
    const headers = await authHeaders();
    const types = [
      'job_accepted', 'job_request', 'review_received',
      'payment_confirmed', 'job_rejected',
    ];
    await Promise.all(
      types.map((type) =>
        fetch(`${API_URL}/api/notifications/preferences`, {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            notificationType: type,
            inAppEnabled: inApp,
            pushEnabled: push,
          }),
        }).catch(() => null),
      ),
    );
  };

  const addApprovedSkill = async (skillId: number) => {
    try {
      const headers = await authHeaders();

      const res = await fetch(`${API_URL}/api/skills/my/${skillId}`, {
        method: 'POST',
        headers,
      });

      if (!res.ok) throw new Error();

      const addedSkill: Skill = await res.json();
      setSkills((prev) => [...prev, addedSkill]);
      setSkillSearch('');
    } catch {
      notify('Could not add skill.');
    }
  };

  const submitNewSkillForApproval = async () => {
    const value = newSkill.trim();
    if (!value) return;

    // Client-side duplicate guard — mirrors student/edit-profile.
    // Shows a friendly pink popup instead of letting the request hit
    // the server and bounce back as a generic 409 error.
    const lc = value.toLowerCase();
    const existing = allSkills.find(
      (s) => s.name.trim().toLowerCase() === lc,
    );
    if (existing) {
      await prettyAlert({
        title: 'Skill already exists',
        message: `"${existing.name}" is already in the skills list — search for it in the box above and add it directly.`,
        kind: 'warning',
      });
      return;
    }
    const alreadyPending = pendingSkills.find(
      (p) => (p.name || '').trim().toLowerCase() === lc,
    );
    if (alreadyPending) {
      await prettyAlert({
        title: 'Already pending approval',
        message: 'You\'ve already submitted this skill. An admin will review it shortly.',
        kind: 'warning',
      });
      return;
    }

    try {
      const headers = await authHeaders();

      const res = await fetch(`${API_URL}/api/skills/submit`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ skillName: value }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = text;
        try { detail = JSON.parse(text).message || text; } catch { /* ignore */ }
        const isDuplicate = res.status === 409
          || /already/i.test(detail || '');
        await prettyAlert({
          title: isDuplicate ? 'Skill already exists' : 'Could not submit skill',
          message: detail
            || 'It may already exist or be pending approval.',
          kind: isDuplicate ? 'warning' : 'error',
        });
        return;
      }

      const pending: PendingSkill = await res.json();
      setPendingSkills((prev) => [...prev, pending]);
      setNewSkill('');
      await prettyAlert({
        title: 'Skill submitted',
        message: "We've sent it to an admin for approval. Once approved you'll see it on your profile.",
        kind: 'success',
      });
    } catch (err: any) {
      await prettyAlert({
        title: 'Could not submit',
        message: err?.message || 'Something went wrong. Please try again.',
        kind: 'error',
      });
    }
  };

  const removeSkill = async (skillId: number) => {
    try {
      const headers = await authHeaders();

      const res = await fetch(`${API_URL}/api/skills/my/${skillId}`, {
        method: 'DELETE',
        headers,
      });

      if (!res.ok) throw new Error();

      setSkills((prev) => prev.filter((s) => s.id !== skillId));
    } catch {
      notify('Could not remove skill.');
    }
  };

  const saveVisibility = async () => {
    try {
      const headers = await authHeaders();

      await fetch(`${API_URL}/api/other-users/me/visibility`, {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hiddenFromGuests: hideGuests,
          hiddenFromStudents: hideStudents,
          hiddenFromOtherUsers: hideOtherUsers,
        }),
      });
    } catch {
      console.log('Could not save visibility settings.');
    }
  };

  const deleteAccount = async () => {
    try {
      const headers = await authHeaders();

      const res = await fetch(`${API_URL}/api/other-users/me`, {
        method: 'DELETE',
        headers,
      });

      if (!res.ok) throw new Error();

      // Optimistic sign-out after delete — same reasoning as the
      // sidebar / sign-out elsewhere: navigate first, clear local
      // session synchronously, invalidate on the server in the
      // background. Skipping the sign-out entirely would leave the
      // user authenticated as a now-orphaned account and the root
      // layout would immediately re-route them to /auth/sign-up.
      notify('Account deleted.');
      signOutAndGo(() => router.replace('/' as any));
    } catch {
      notify('Could not delete account.');
    }
  };

  const switchPlan = () => {
    router.push('/choose-plan?type=user');
  };

  const cancelSubscription = async () => {
    try {
      const headers = await authHeaders();

      const res = await fetch(`${API_URL}/api/subscriptions/me`, {
        method: 'DELETE',
        headers,
      });

      if (!res.ok) throw new Error();

      notify('Subscription cancelled.');
      setSubscription(null);
    } catch {
      notify('Could not cancel subscription.');
    }
  };

  const handleSaveAll = async () => {
    await saveChanges();
    await saveVisibility();
  };

  const filteredSkills = useMemo(() => {
    if (!skillSearch.trim()) return [];

    return allSkills
      .filter(
        (skill) =>
          skill.name.toLowerCase().includes(skillSearch.toLowerCase()) &&
          !skills.some((s) => s.id === skill.id)
      )
      // Was .slice(0, 5). Raised to 50 — user asked for no limits.
      .slice(0, 50);
  }, [skillSearch, allSkills, skills]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.centerText}>Loading edit profile...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !profile) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.retryButton} onPress={loadData}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        // 'handled' so taps on the city autocomplete dropdown rows
        // are not eaten by the keyboard-dismiss gesture on mobile.
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.page}>
          {/* Back-arrow header — arrow + "Edit Profile" inline on a
              single row. Mirrors student/business edit-profile so the
              three worker-role edit pages share the exact same chrome. */}
          <Pressable
            onPress={() => router.back()}
            style={styles.backRow}
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color="#FF0A6C" />
            <Text style={styles.title}>Edit Profile</Text>
          </Pressable>

          <View style={styles.card}>
            <Pressable style={styles.avatarArea} onPress={onPickAvatar}>
              {profile.avatarUrl ? (
                <Image source={{ uri: profile.avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Ionicons name="person" size={34} color="#FFFFFF" />
                </View>
              )}

              {avatarUploading ? (
                <ActivityIndicator color="#FF0A6C" />
              ) : (
                <Text style={styles.changePhoto}>
                  {profile.avatarUrl ? 'Tap to change photo' : 'Tap to upload photo'}
                </Text>
              )}
              <Text style={styles.changePhotoHint}>PNG or JPG, up to 8 MB.</Text>
            </Pressable>

            {isWeb ? (
              <input
                ref={avatarInputRef as any}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleAvatarChange}
              />
            ) : null}

            {/* LEFT COLUMN on web — Personal Information sits alone here
                because it's by far the tallest section. The outer card's
                alignItems:'stretch' lets it grow to match the right
                column's combined height. On mobile (single column) it
                simply becomes the first full-width card in the stack. */}
            <Section icon="person-outline" title="Personal Information">
              {/* Pair name fields in a single row so the section reads
                  as organised pieces, not a long single-column list.
                  Stacks on mobile via fieldRow's flexDirection:'column'. */}
              <View style={styles.fieldRow}>
                <Input
                  label="First Name"
                  required
                  hint="Letters only, 2–60 chars."
                  value={profile.firstName}
                  onChangeText={(v) => updateField('firstName', v)}
                />
                <Input
                  label="Last Name"
                  required
                  hint="Letters only, 2–60 chars."
                  value={profile.lastName}
                  onChangeText={(v) => updateField('lastName', v)}
                />
              </View>

              {/* DOB now uses the same tap-to-pick mini calendar the
                  student page uses, instead of the bare DD/MM/YYYY
                  text field. The field always emits DD/MM/YYYY back;
                  the save handler runs dobToIso() so the backend
                  still gets ISO. */}
              <DateOfBirthField
                label="Date of Birth"
                value={isoToDob(profile.dateOfBirth)}
                onChangeText={(v) => updateField('dateOfBirth', v)}
                labelStyle={styles.label}
                hintStyle={styles.fieldHint}
              />

              <Text style={styles.label}>Gender</Text>
              <Text style={styles.fieldHint}>Pick one — used in stats only, never shown publicly.</Text>
              {/* Pill-shaped gender chips, matching the student page.
                  Uses genderOptions/genderOption (999 radius pills) so
                  the chips don't look like the squarer Skills badges. */}
              <View style={styles.genderOptions}>
                {GENDER_OPTIONS.map((g) => (
                  <Pressable
                    key={g}
                    style={[
                      styles.genderOption,
                      profile.gender === g && styles.optionActive,
                    ]}
                    onPress={() => updateField('gender', g)}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        profile.gender === g && styles.optionTextActive,
                      ]}
                    >
                      {g}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {/* Country first so the City autocomplete can scope to
                  the picked country, AND so the Phone field below can
                  inherit the calling-code prefix. Paired in a fieldRow
                  so they sit side-by-side on web and stack on mobile. */}
              <View style={styles.fieldRow}>
                <View style={styles.inputGroup}>
                  <CountryField
                    label="Country"
                    hint="Pick from the list. Sets your phone prefix."
                    value={profile.country}
                    onSelect={(name, cca2, calling) => {
                      updateField('country', name);
                      // Mirror the signup-form behaviour: picking a new
                      // country switches the phone prefix to match.
                      if (cca2) setPhoneCountryCode(cca2);
                      if (calling) setPhoneCallingCode(calling);
                    }}
                    labelStyle={styles.label}
                    hintStyle={styles.fieldHint}
                    inputStyle={styles.formFieldInput}
                  />
                </View>
                <View style={styles.inputGroup}>
                  <CityField
                    label="City"
                    hint="Type to search — scoped to the country above."
                    countryCode={
                      COUNTRIES.find(
                        (c) => c.name === (profile.country || '').trim(),
                      )?.cca2
                    }
                    value={profile.city || ''}
                    onChange={(v) => updateField('city', v)}
                    labelStyle={styles.label}
                    hintStyle={styles.fieldHint}
                    inputStyle={styles.formFieldInput}
                  />
                </View>
              </View>

              {/* Phone with the same split prefix + digits widget the
                  signup page uses, placed BELOW the country picker so
                  the prefix chip auto-fills from the country above. */}
              <PhoneField
                label="Phone"
                hint="Country code is filled in from the country above. Type your local number — we'll validate it for that country."
                countryCode={phoneCountryCode}
                callingCode={phoneCallingCode}
                value={phoneDigits}
                onChange={setPhoneDigits}
                labelStyle={styles.label}
                hintStyle={styles.fieldHint}
              />

              <Input
                label="Address"
                hint="Street, building, floor — your home address."
                value={profile.address || ''}
                onChangeText={(v) => updateField('address', v)}
              />

              <Input
                label="Bio"
                hint="Optional. A short paragraph about you. Up to 500 characters."
                value={profile.bio || ''}
                onChangeText={(v) => updateField('bio', v)}
                multiline
              />
            </Section>

            {/* RIGHT COLUMN on web — Work, Skills, Subscription stack
                vertically so their cumulative height balances Personal
                Information on the left. On mobile the rightColumn
                becomes width:100% and each inner Section becomes its
                own full-width card via sectionFullInColumn. */}
            <View style={styles.rightColumn}>
              <Section
                icon="briefcase-outline"
                title="Work Information"
                style={styles.sectionFullInColumn}
              >
                <Input
                  label="Occupation"
                  value={profile.occupation || ''}
                  onChangeText={(v) => updateField('occupation', v)}
                />

                <Input
                  label="Work Experience (years)"
                  value={profile.workExperienceYears?.toString() || ''}
                  onChangeText={(v) => updateField('workExperienceYears', v)}
                />
              </Section>

              <Section
                icon="ribbon-outline"
                title="Skills"
                style={styles.sectionFullInColumn}
              >
                <TextInput
                  value={skillSearch}
                  onChangeText={setSkillSearch}
                  placeholder="Search skills..."
                  placeholderTextColor="#A1A1AA"
                  style={styles.input}
                />

                {filteredSkills.map((skill) => (
                  <Pressable
                    key={skill.id}
                    style={styles.searchSkillRow}
                    onPress={() => addApprovedSkill(skill.id)}
                  >
                    <Text style={styles.searchSkillText}>{skill.name}</Text>
                    <Ionicons name="add-circle-outline" size={16} color="#FF0A6C" />
                  </Pressable>
                ))}

                <View style={styles.skillsWrap}>
                  {skills.map((skill) => (
                    <View key={skill.id} style={styles.skillBadge}>
                      <Text style={styles.skillText}>{skill.name}</Text>
                      <Pressable onPress={() => removeSkill(skill.id)}>
                        <Ionicons name="close" size={12} color="#FF0A6C" />
                      </Pressable>
                    </View>
                  ))}

                  {pendingSkills.map((skill) => (
                    <View key={skill.id} style={styles.pendingBadge}>
                      <Text style={styles.pendingSkillText}>{skill.name}</Text>
                      <Text style={styles.pendingText}>Pending approval</Text>
                    </View>
                  ))}
                </View>

                <Text style={styles.subTitle}>Add New Skill</Text>

                <TextInput
                  value={newSkill}
                  onChangeText={setNewSkill}
                  placeholder="Skill name"
                  placeholderTextColor="#A1A1AA"
                  style={styles.input}
                />

                <Pressable
                  style={styles.addSkillButton}
                  onPress={submitNewSkillForApproval}
                >
                  <Ionicons name="add" size={15} color="#FFFFFF" />
                  <Text style={styles.addSkillText}>Submit for Approval</Text>
                </Pressable>
              </Section>

              <Section
                icon="card-outline"
                title="Subscription"
                style={styles.sectionFullInColumn}
              >
                <View style={styles.subscriptionCard}>
                  {subscription ? (
                    <>
                      <InfoLine
                        label="Current Plan"
                        value={formatText(subscription.planType)}
                      />

                      <InfoLine
                        label="Price"
                        value={`${subscription.amount} ${subscription.currency} / ${formatText(subscription.planType)}`}
                      />

                      <InfoLine
                        label="Next Billing Date"
                        value={formatDate(subscription.currentPeriodEnd)}
                      />

                      <InfoLine
                        label="Payment Provider"
                        value={formatText(subscription.paymentProvider)}
                      />

                      <Pressable style={styles.switchPlanButton} onPress={switchPlan}>
                        <Text style={styles.switchPlanText}>Switch Plan</Text>
                      </Pressable>

                      <Pressable
                        style={styles.cancelSubButton}
                        onPress={cancelSubscription}
                      >
                        <Text style={styles.cancelSubText}>Cancel Subscription</Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Text style={styles.subscriptionEmpty}>
                        No active subscription found.
                      </Text>

                      <Pressable style={styles.switchPlanButton} onPress={switchPlan}>
                        <Text style={styles.switchPlanText}>Choose Plan</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </Section>
            </View>

            {/* Privacy + Notifications share one full-width row so the
                page ends compactly on web (each takes ~half). On mobile
                they stack via flexWrap on the row container +
                sectionHalf's mobile fallback (flexBasis:'100%'). */}
            <View style={styles.privacyRow}>
              <Section
                icon="eye-off-outline"
                title="Privacy Settings"
                style={[styles.sectionHalf, isNarrowWeb && styles.sectionFullSmallWeb]}
              >
                <ToggleRow
                  title="Hide from Guests"
                  description="Your profile won't be visible to non-registered users"
                  value={hideGuests}
                  onValueChange={setHideGuests}
                />

                <ToggleRow
                  title="Hide from Students"
                  description="Other students won't see your profile"
                  value={hideStudents}
                  onValueChange={setHideStudents}
                />

                <ToggleRow
                  title="Hide from Other Users"
                  description="Non-student job seekers won't see your profile"
                  value={hideOtherUsers}
                  onValueChange={setHideOtherUsers}
                />
              </Section>

              <Section
                icon="notifications-outline"
                title="Notification Settings"
                style={[styles.sectionHalf, isNarrowWeb && styles.sectionFullSmallWeb]}
              >
                <ToggleRow
                  title="In-App Notifications"
                  description="Receive notifications inside the app"
                  value={inApp}
                  onValueChange={setInApp}
                />

                <ToggleRow
                  title="Push Notifications"
                  description="Receive push notifications on your device"
                  value={push}
                  onValueChange={setPush}
                />
              </Section>
            </View>

            {/* CV section — full-width pink-bordered card. Two CTAs:
                upload an existing PDF, or generate one with AI based
                on a short prompt. Sits right before the action grid. */}
            <View style={ouCvStyles.cvCard}>
              <View style={ouCvStyles.cvHeader}>
                <View style={ouCvStyles.cvIconBox}>
                  <Ionicons name="document-text" size={16} color="#FF0062" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={ouCvStyles.cvTitle}>Your CV</Text>
                  <Text style={ouCvStyles.cvSubtitle}>
                    Upload a PDF you've already made, or let our AI write a
                    fresh CV based on your profile + a one-line brief.
                  </Text>
                </View>
              </View>

              {profile?.cvUrl ? (
                <View style={ouCvStyles.cvCurrentRow}>
                  <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                  <Text style={ouCvStyles.cvCurrentText}>
                    A CV is on file.{' '}
                    <Text
                      style={ouCvStyles.cvCurrentLink}
                      onPress={() => {
                        // OPEN ONLY — never auto-download. The PDF
                        // viewer (Safari on web, in-app browser on
                        // mobile) provides its own download/save
                        // controls.
                        if (profile?.cvUrl) Linking.openURL(profile.cvUrl);
                      }}
                    >
                      Open
                    </Text>
                  </Text>
                </View>
              ) : (
                <Text style={ouCvStyles.cvEmptyText}>
                  No CV uploaded yet — pick a PDF or use the AI generator below.
                </Text>
              )}

              <View style={ouCvStyles.cvButtonRow}>
                <Pressable
                  style={({ pressed }) => [
                    ouCvStyles.cvUploadBtn,
                    pressed && { opacity: 0.9 },
                    cvUploading && { opacity: 0.6 },
                  ]}
                  onPress={onPickCv}
                  disabled={cvUploading || aiGenerating}
                >
                  {cvUploading ? (
                    <ActivityIndicator color="#FF0062" />
                  ) : (
                    <>
                      <Ionicons name="cloud-upload-outline" size={15} color="#FF0062" />
                      <Text style={ouCvStyles.cvUploadBtnText}>
                        {profile?.cvUrl ? 'Replace with PDF' : 'Upload PDF'}
                      </Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    ouCvStyles.cvAiBtn,
                    pressed && { opacity: 0.92 },
                    aiGenerating && { opacity: 0.6 },
                  ]}
                  onPress={() => setAiCvOpen(true)}
                  disabled={cvUploading || aiGenerating}
                >
                  <Ionicons name="sparkles" size={15} color="#FFFFFF" />
                  <Text style={ouCvStyles.cvAiBtnText}>
                    {aiGenerating ? 'Generating…' : 'Generate with AI ✨'}
                  </Text>
                </Pressable>
              </View>
              {isWeb ? (
                <input
                  ref={cvInputRef as any}
                  type="file"
                  accept="application/pdf"
                  onChange={handleCvChange}
                  style={{ display: 'none' } as any}
                />
              ) : null}
            </View>

            {/* 2×2 action button grid — matches student / business
                edit-profile. Save + Change Password on top, Log Out +
                Delete Account below. */}
            <View style={styles.buttonGrid}>
              <Pressable
                style={styles.gridSave}
                onPress={handleSaveAll}
                disabled={saving}
              >
                <Text style={styles.gridSaveText}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Text>
              </Pressable>

              <Pressable
                style={styles.gridOutline}
                onPress={() => setChangePasswordOpen(true)}
              >
                <Text style={styles.gridOutlineText}>Change Password</Text>
              </Pressable>

              <Pressable style={styles.gridSecondary} onPress={handleSignOut}>
                <Text style={styles.gridSecondaryText}>Log Out</Text>
              </Pressable>

              <Pressable
                style={styles.gridDanger}
                onPress={() => setDeleteOpen(true)}
              >
                <Text style={styles.gridDangerText}>Delete Account</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>

      <ChangePasswordModal
        visible={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />

      <DeleteModal
        visible={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onDelete={deleteAccount}
      />

      {/* AI CV prompt modal — shared design with the student page. */}
      <OuAiCvModal
        visible={aiCvOpen}
        prompt={aiPrompt}
        setPrompt={setAiPrompt}
        generating={aiGenerating}
        onClose={() => { if (!aiGenerating) setAiCvOpen(false); }}
        onGenerate={generateCvWithAi}
      />
    </SafeAreaView>
  );
}

function OuAiCvModal({
  visible,
  prompt,
  setPrompt,
  generating,
  onClose,
  onGenerate,
}: {
  visible: boolean;
  prompt: string;
  setPrompt: (v: string) => void;
  generating: boolean;
  onClose: () => void;
  onGenerate: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={ouCvStyles.modalOverlay}>
        <View style={ouCvStyles.modalCard}>
          <View style={ouCvStyles.modalHeader}>
            <Ionicons name="sparkles" size={18} color="#FF0062" />
            <Text style={ouCvStyles.modalTitle}>Generate your CV with AI</Text>
          </View>
          <Text style={ouCvStyles.modalBody}>
            Tell us in a sentence or two what the CV is for — the role you're
            applying to, the tone you want, anything you want emphasised.
            We'll pull from your profile and ship you back a polished PDF.
          </Text>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            multiline
            placeholder="e.g. CV for a barista role, emphasise customer service & multitasking."
            placeholderTextColor="#9CA3AF"
            style={ouCvStyles.modalInput}
            editable={!generating}
          />
          <View style={ouCvStyles.modalActions}>
            <Pressable
              style={({ pressed }) => [
                ouCvStyles.modalCancel,
                pressed && { opacity: 0.9 },
                generating && { opacity: 0.6 },
              ]}
              onPress={onClose}
              disabled={generating}
            >
              <Text style={ouCvStyles.modalCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                ouCvStyles.modalGenerate,
                pressed && { opacity: 0.9 },
                generating && { opacity: 0.7 },
              ]}
              onPress={onGenerate}
              disabled={generating}
            >
              {generating ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="sparkles" size={14} color="#FFFFFF" />
                  <Text style={ouCvStyles.modalGenerateText}>Generate CV</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ouCvStyles = StyleSheet.create({
  cvCard: {
    width: '100%',
    alignSelf: 'stretch',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    padding: 18,
    gap: 14,
    shadowColor: '#FF0062',
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    marginBottom: 16,
    marginTop: 4,
  },
  cvHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cvIconBox: {
    width: 36, height: 36, borderRadius: 12,
    backgroundColor: '#FFF0F6',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#FFD8E7',
  },
  cvTitle: { fontSize: 15, fontWeight: '900', color: '#100525' },
  cvSubtitle: { fontSize: 12, color: '#6B7280', lineHeight: 17, marginTop: 2 },
  cvCurrentRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 8,
    backgroundColor: '#ECFDF5', borderRadius: 10,
    borderWidth: 1, borderColor: '#BBF7D0',
  },
  cvCurrentText: { color: '#0E7A3A', fontWeight: '700', fontSize: 12.5, flex: 1 },
  cvCurrentLink: { color: '#FF0062', fontWeight: '900' },
  cvEmptyText: { color: '#6B7280', fontSize: 12.5 },
  cvButtonRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  cvUploadBtn: {
    flex: 1, flexBasis: 200,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5, borderColor: '#FF0062',
  },
  cvUploadBtnText: { color: '#FF0062', fontWeight: '900', fontSize: 13 },
  cvAiBtn: {
    flex: 1, flexBasis: 200,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FF0062',
    shadowColor: '#FF0062',
    shadowOpacity: 0.2, shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  cvAiBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },

  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(16,5,37,0.5)',
    alignItems: 'center', justifyContent: 'center', padding: 20,
  },
  modalCard: {
    width: '100%', maxWidth: 520,
    backgroundColor: '#FFFFFF',
    borderRadius: 22, padding: 22,
    borderWidth: 1.5, borderColor: '#FFD8E7',
    shadowColor: '#FF0062', shadowOpacity: 0.2,
    shadowRadius: 24, shadowOffset: { width: 0, height: 10 },
    gap: 12,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: '#100525' },
  modalBody: { fontSize: 13, color: '#6B7280', lineHeight: 19 },
  modalInput: {
    minHeight: 110,
    borderWidth: 1.5, borderColor: '#FFD8E7',
    borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 13, color: '#100525',
    textAlignVertical: 'top',
    backgroundColor: '#FFFCFD',
    outlineStyle: 'none' as any,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  modalCancel: {
    paddingHorizontal: 16, paddingVertical: 11, borderRadius: 12,
    borderWidth: 1.5, borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  modalCancelText: { color: '#6B7280', fontWeight: '900', fontSize: 12.5 },
  modalGenerate: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12,
    backgroundColor: '#FF0062',
  },
  modalGenerateText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
});

function Section({
  icon = 'pricetag-outline',
  title,
  children,
  style,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
  /** Optional override — used to widen a section to fill a wrapper
   *  column (`sectionFullInColumn`) or pin it to a half-row inside
   *  the privacyRow (`sectionHalf`). Matches the same prop on the
   *  student edit-profile page so behaviour stays consistent. */
  style?: any;
}) {
  return (
    <View style={[styles.section, style]}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={15} color="#FF0A6C" />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Input({
  label,
  value,
  onChangeText,
  multiline,
  required,
  hint,
}: {
  label: string;
  value: string;
  onChangeText?: (v: string) => void;
  multiline?: boolean;
  required?: boolean;
  hint?: string;
}) {
  return (
    <View style={styles.inputGroup}>
      <Text style={styles.label}>
        {label} {required ? <Text style={styles.required}>*</Text> : null}
      </Text>
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}

      <TextInput
        value={value}
        onChangeText={onChangeText}
        editable={!!onChangeText}
        multiline={multiline}
        placeholderTextColor="#A1A1AA"
        style={[styles.input, multiline && styles.textarea]}
      />
    </View>
  );
}

function ToggleRow({
  title,
  description,
  value,
  onValueChange,
}: {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.toggleText}>{title}</Text>
        {!!description && <Text style={styles.toggleDescription}>{description}</Text>}
      </View>

      {/* Light-pink contour around the Switch so the OFF state is
          visible on a light card. Mirrors student / business edit-
          profile so every toggle in the app reads the same way. */}
      <View
        style={[
          styles.toggleWrap,
          value && styles.toggleWrapOn,
        ]}
      >
        <Switch
          value={value}
          onValueChange={onValueChange}
          trackColor={{ false: '#FFE4EE', true: '#FF9AC3' }}
          thumbColor={value ? '#FF0A6C' : '#FFFFFF'}
          ios_backgroundColor="#FFE4EE"
        />
      </View>
    </View>
  );
}

function InfoLine({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;

  return (
    <View style={styles.infoLine}>
      <Text style={styles.infoLineLabel}>{label}</Text>
      <Text style={styles.infoLineValue}>{value}</Text>
    </View>
  );
}

function ChangePasswordModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setBusy(false);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const update = async () => {
    // Same rules as signup — 8+ chars, 1 uppercase, 1 special, no spaces.
    const pwErr = checkPassword(next);
    if (pwErr) { notify(pwErr); return; }
    if (next !== confirm) {
      notify("Passwords don't match.");
      return;
    }
    if (next === current) {
      notify('New password must be different from the current one.');
      return;
    }
    try {
      setBusy(true);
      const { data: { session } } = await supabase.auth.getSession();
      const email = session?.user?.email;
      if (!email) {
        notify('Could not confirm your account. Sign in again and retry.');
        return;
      }
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password: current,
      });
      if (signInErr) {
        notify('Current password is incorrect.');
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({ password: next });
      if (updateErr) {
        notify(updateErr.message || 'Could not update password.');
        return;
      }
      notify('Password updated.');
      reset();
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.modalTitle}>Change Password</Text>

          <TextInput
            placeholder="Current Password"
            placeholderTextColor="#A1A1AA"
            style={styles.input}
            secureTextEntry
            value={current}
            onChangeText={setCurrent}
            editable={!busy}
          />

          <TextInput
            placeholder="New Password"
            placeholderTextColor="#A1A1AA"
            style={styles.input}
            secureTextEntry
            value={next}
            onChangeText={setNext}
            editable={!busy}
          />

          <TextInput
            placeholder="Confirm New Password"
            placeholderTextColor="#A1A1AA"
            style={styles.input}
            secureTextEntry
            value={confirm}
            onChangeText={setConfirm}
            editable={!busy}
          />

          <View style={styles.modalButtons}>
            <Pressable style={styles.cancelModalButton} onPress={close} disabled={busy}>
              <Text style={styles.cancelModalText}>Cancel</Text>
            </Pressable>

            <Pressable
              style={[styles.modalPinkButton, busy && { opacity: 0.6 }]}
              onPress={update}
              disabled={busy}
            >
              <Text style={styles.modalPinkText}>
                {busy ? 'Updating…' : 'Update Password'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DeleteModal({
  visible,
  onClose,
  onDelete,
}: {
  visible: boolean;
  onClose: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.modalTitle}>Delete Account</Text>

          <Text style={styles.modalDescription}>
            Are you sure you want to delete your account? This action cannot be
            undone and all your data will be permanently deleted.
          </Text>

          <View style={styles.modalButtons}>
            <Pressable style={styles.cancelModalButton} onPress={onClose}>
              <Text style={styles.cancelModalText}>Cancel</Text>
            </Pressable>

            <Pressable style={styles.deleteModalButton} onPress={onDelete}>
              <Text style={styles.modalPinkText}>Delete Account</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function formatDate(date?: string | null) {
  if (!date) return '';

  return new Date(date).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatText(text?: string | null) {
  if (!text) return '';

  return text
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  scroll: {
    paddingBottom: 100,
  },

  page: {
    width: '100%',
    // Wider canvas so two section cards fit side by side on web.
    maxWidth: isWeb ? 1180 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 32 : 14,
    paddingTop: 12,
    backgroundColor: '#FFF7FB',
  },

  // Back-arrow + title row — replaces the old standalone circular
  // back button + centered title. Chevron and "Edit Profile" now sit
  // inline on a single row, matching student / business edit-profile
  // so all worker-role edit pages share the same chrome.
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: 14,
  },

  // Left-aligned title (was centered). Slightly smaller on mobile so
  // it doesn't dominate a narrow viewport once it's no longer
  // centered. Matches the student page exactly.
  title: {
    fontSize: isWeb ? 26 : 20,
    fontWeight: '900',
    color: '#100525',
    marginLeft: 2,
  },

  // Flex-wrap row container — sections flow 2-up on web, stack on
  // mobile. Avatar / buttons span the full row.
  card: {
    flexDirection: isWeb ? 'row' : 'column',
    flexWrap: 'wrap',
    backgroundColor: 'transparent',
    padding: 0,
    marginBottom: 20,
    gap: 10,
    // alignItems: 'stretch' (was 'flex-start') so the two columns on
    // web grow to equal height. Empty horizontal space below a
    // shorter Section card no longer drags the next Section into a
    // misaligned new row — adjacent Sections in the same row now
    // share the same bottom edge, eliminating the ragged white
    // bands the user was complaining about.
    alignItems: isWeb ? 'stretch' : 'flex-start',
  },
  required: { color: '#FF0A6C', fontWeight: '900' },
  fieldHint: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 16,
    marginBottom: 6,
    marginTop: -2,
  },
  changePhotoHint: {
    fontSize: 10,
    color: '#9CA3AF',
    marginTop: 2,
  },
  // Pickable-option row used for Gender. width:'100%' anchors the wrap
  // to the section card edge so the chips can never bleed past it.
  // Bigger marginBottom adds breathing room between consecutive
  // sections.
  optionsRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  option: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 11,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  optionActive: {
    backgroundColor: '#FF0A6C',
  },
  optionText: {
    fontSize: 11,
    color: '#555',
    fontWeight: '700',
  },
  optionTextActive: {
    color: '#FFFFFF',
  },
  // Action toolbar spans the full row width.
  buttonGrid: {
    width: '100%',
    flexBasis: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    padding: 12,
  },
  gridSave: {
    flexBasis: '48%',
    flexGrow: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridSaveText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  gridOutline: {
    flexBasis: '48%',
    flexGrow: 1,
    height: 40,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridOutlineText: { color: '#FF0A6C', fontSize: 12, fontWeight: '900' },
  gridSecondary: {
    flexBasis: '48%',
    flexGrow: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridSecondaryText: { color: '#374151', fontSize: 12, fontWeight: '900' },
  gridDanger: {
    flexBasis: '48%',
    flexGrow: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridDangerText: { color: '#DC2626', fontSize: 12, fontWeight: '900' },
  // Avatar header — full-row pink-bordered card so it always sits on
  // its own row above the section grid.
  avatarArea: {
    width: '100%',
    flexBasis: '100%',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#FFD8E7',
    paddingVertical: 18,
    paddingHorizontal: 18,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },

  avatar: {
    width: 82,
    height: 82,
    borderRadius: 41,
    marginBottom: 8,
  },

  avatarPlaceholder: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },

  changePhoto: {
    fontSize: 11,
    color: '#FF0A6C',
    fontWeight: '700',
  },

  // Pink-accented section card. ~49% width on web; full width on
  // mobile. Stronger pink contour + pink-tinted shadow so each card
  // reads as its own surface against the soft-pink page bg —
  // matches the student / business edit-profile pages.
  section: {
    flexBasis: isWeb ? '49%' : '100%',
    flexGrow: 1,
    minWidth: isWeb ? 320 : undefined,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: isWeb ? 14 : 14,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  sectionFull: {
    flexBasis: '100%',
    minWidth: '100%',
  },
  // Right column on web — holds the Work, Skills, Subscription stack
  // next to Personal Information. On mobile collapses to a full-width
  // column so its children still stack as standalone cards.
  rightColumn: {
    ...(isWeb
      ? { flexBasis: '49%', flexGrow: 1, minWidth: 320 }
      : { width: '100%' }),
    flexDirection: 'column',
    // Generous gap so the three stacked cards never look like they
    // are touching — important on mobile where this becomes the only
    // separator between Work, Skills and Subscription.
    gap: 18,
  },
  // Sections nested inside a column wrapper (rightColumn) fill the
  // column width instead of trying to be 49% of the outer card.
  sectionFullInColumn: {
    flexBasis: 'auto',
    width: '100%',
    minWidth: '100%',
  },
  // Privacy + Notifications row — both half-width on web, stacked on
  // mobile via the inner sectionHalf's mobile fallback. alignItems
  // stretch so both cards share the same height even when one has
  // more rows than the other.
  privacyRow: {
    width: '100%',
    flexBasis: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'stretch',
  },
  sectionHalf: {
    // Locked to half-and-half on web with a max-width so the two
    // cards always match in width (without max-width they could
    // drift apart when one side's content pushed beyond 49%).
    flexBasis: isWeb ? '49.5%' : '100%',
    flexGrow: 1,
    maxWidth: isWeb ? '49.5%' as any : undefined,
    minWidth: isWeb ? 280 : undefined,
  },
  // Narrow-web override applied on top of sectionHalf so the Privacy
  // and Notification cards span the full container width on a phone-
  // sized browser window, matching every other Section on this page
  // at that viewport. Wide web stays 49.5/49.5, native stays 100%.
  sectionFullSmallWeb: {
    flexBasis: '100%' as any,
    maxWidth: '100%' as any,
    minWidth: 0 as any,
    width: '100%',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#100525',
  },
  sectionBody: { gap: 2 },

  // Pair-of-fields row used by First/Last Name and Country/City.
  // Side-by-side on web (so the form reads as organised pairs); on
  // mobile it stacks vertically so each input has the full card
  // width and stays comfortable to fill in with a thumb.
  //
  // `alignItems: 'stretch'` lines up the two children to the SAME
  // height so when one input grows (e.g. CityField shows a multi-line
  // suggestion list) the paired one matches it instead of leaving a
  // ragged bottom edge. Cosmetic-only — same behaviour on mobile
  // where the row is column-stacked anyway.
  fieldRow: {
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'stretch' : undefined,
    gap: 10,
  },

  // Legacy nameRow / nameInput aliases — kept so any older references
  // elsewhere don't break. New code should use `fieldRow` instead.
  nameRow: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: isWeb ? 12 : 0,
  },

  nameInput: {
    flex: 1,
  },

  // Pill-shaped gender chips. Distinct from the squarer `option`
  // chips so this row reads as multiple-choice rather than tags.
  // Same look the student page uses for its gender row.
  genderOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 8,
    marginBottom: 14,
  },
  genderOption: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },

  inputGroup: {
    marginBottom: 6,
    // When two inputGroups sit inside a fieldRow on web, give each one
    // an equal share of the width and let them stretch to the row's
    // height so paired fields (Country/City) line up cleanly.
    ...(isWeb ? { flex: 1 } : {}),
  },

  label: {
    fontSize: 10,
    color: '#6B7280',
    fontWeight: '900',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },

  input: {
    minHeight: 40,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 10,
    paddingHorizontal: 11,
    fontSize: 12.5,
    color: '#100525',
    outlineStyle: 'none' as any,
  },
  // Shared override passed to CountryField / CityField so their inner
  // input boxes match every other input on this card — same grey
  // background, soft contour, identical height. Without it those two
  // controls render as white pills and look out-of-family.
  formFieldInput: {
    width: '100%',
    minHeight: 40,
    height: 40,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 12.5,
    backgroundColor: '#FAFAFD',
  },

  textarea: {
    height: 82,
    paddingTop: 9,
    textAlignVertical: 'top',
  },

  skillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },

  skillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F1F5',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },

  skillText: {
    fontSize: 10,
    color: '#475569',
    fontWeight: '700',
  },

  pendingBadge: {
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FF0A6C',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },

  pendingSkillText: {
    fontSize: 10,
    color: '#100525',
    fontWeight: '800',
  },

  pendingText: {
    fontSize: 9,
    color: '#FF0A6C',
    fontWeight: '700',
    marginTop: 2,
  },

  searchSkillRow: {
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  searchSkillText: {
    fontSize: 12,
    color: '#100525',
    fontWeight: '700',
  },

  subTitle: {
    fontSize: 12,
    color: '#100525',
    fontWeight: '800',
    marginTop: 16,
    marginBottom: 8,
  },

  addSkillButton: {
    height: 42,
    backgroundColor: '#FF0A6C',
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },

  addSkillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },

  toggleRow: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#ECECF2',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },

  toggleText: {
    fontSize: 12,
    color: '#100525',
    fontWeight: '800',
  },
  // Light-pink contour around the Switch so the OFF state is visible
  // on the white toggle row. Mirrors student / business edit-profile.
  toggleWrap: {
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    borderRadius: 999,
    paddingHorizontal: 4,
    paddingVertical: 2,
    backgroundColor: '#FFFFFF',
  },
  toggleWrapOn: {
    borderColor: '#FF0A6C',
    backgroundColor: '#FFF0F6',
  },

  toggleDescription: {
    fontSize: 10,
    color: '#6B7280',
    marginTop: 3,
    lineHeight: 14,
  },

  subscriptionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },

  infoLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 14,
    marginBottom: 10,
  },

  infoLineLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '700',
  },

  infoLineValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 11,
    color: '#100525',
    fontWeight: '800',
  },

  subscriptionEmpty: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 12,
  },

  switchPlanButton: {
    height: 40,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },

  switchPlanText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },

  cancelSubButton: {
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    backgroundColor: '#FFFFFF',
  },

  cancelSubText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '800',
  },

  saveButton: {
    height: 44,
    backgroundColor: '#FF0A6C',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },

  saveText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },

  outlineButton: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    backgroundColor: '#FFFFFF',
  },

  outlineText: {
    color: '#FF0A6C',
    fontSize: 12,
    fontWeight: '800',
  },

  logoutButton: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#9CA3AF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },

  logoutText: {
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '800',
  },

  deleteButton: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },

  deleteText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '800',
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },

  modalBox: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },

  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#100525',
    marginBottom: 4,
  },

  modalDescription: {
    fontSize: 12,
    color: '#4B5563',
    lineHeight: 18,
    marginBottom: 8,
  },

  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },

  cancelModalButton: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },

  cancelModalText: {
    color: '#374151',
    fontWeight: '700',
    fontSize: 12,
  },

  modalPinkButton: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
  },

  deleteModalButton: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalPinkText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },

  centerText: {
    marginTop: 8,
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
  },

  errorText: {
    fontSize: 12,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 12,
  },

  retryButton: {
    backgroundColor: '#FF0A6C',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 9,
  },

  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
});