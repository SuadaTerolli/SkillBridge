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
import CityField from '../../components/CityField';
import CountryField from '../../components/CountryField';
import { COUNTRIES } from '../../lib/countries';
import DateOfBirthField from '../../components/DateOfBirthField';
import PhoneField, {
  combinePhone,
  validatePhoneForCountry,
} from '../../components/PhoneField';
import { prettyAlert, type PrettyAlertKind } from '../../components/PrettyAlert';

/**
 * Local Alert shim — every `Alert.alert(title, message)` call below
 * routes to the branded pink prettyAlert modal so the student
 * edit-profile page never shows a bare native popup. See the
 * matching helper in business/edit-profile for the full rationale.
 */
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

/**
 * `notify(message, kind?)` — convenience wrapper for raw `notify(...)`
 * sites. Picks a friendly title from the kind (or auto-detects from
 * the message) so every popup in this screen routes through the
 * branded pink prettyAlert host instead of the OS-native white
 * window.alert / Alert.alert. Replaces every bare `notify(...)` call
 * the file used to make.
 */
function notify(message: any, kind: PrettyAlertKind = 'info') {
  const msg = String(message ?? '');
  const m = msg.toLowerCase();
  let resolvedKind: PrettyAlertKind = kind;
  let title = 'Notice';
  if (m.includes('saved') || m.includes('updated') || m.includes('success') || m.includes('deleted')) {
    resolvedKind = 'success'; title = 'Done';
  } else if (m.includes('could not') || m.includes("couldn'") || m.includes('fail') || m.includes('wrong') || m.includes('incorrect') || m.includes('error')) {
    resolvedKind = 'error'; title = "Something went wrong";
  } else if (m.includes('must be') || m.includes('please') || m.includes('required') || m.includes('too large') || m.includes('too small') || m.includes("don't match") || m.includes('different')) {
    resolvedKind = 'warning'; title = 'Heads up';
  }
  if (kind !== 'info') resolvedKind = kind;
  void prettyAlert({ title, message: msg, kind: resolvedKind });
}

/**
 * Split a canonical "+CCNNNNN" phone number into its calling code and
 * local-digit parts so the PhoneField widget can render them as a
 * prefix chip + national-format input. The fallback calling code is
 * used when the stored value is empty or missing the "+" prefix so
 * the field starts off matching the user's profile country.
 *
 * Mirrors the helper in app/other-user/edit-profile.tsx — kept inline
 * here rather than imported so each edit-profile page stays
 * self-contained and easy to scan when chasing a bug.
 */
function splitPhone(stored: string | null | undefined, fallbackCC?: string):
  { callingCode: string; digits: string }
{
  const raw = String(stored ?? '').trim();
  if (!raw) return { callingCode: fallbackCC ?? '', digits: '' };
  if (raw.startsWith('+')) {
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
  return { callingCode: fallbackCC ?? '', digits: raw.replace(/\D/g, '') };
}

/**
 * Convert a backend ISO date (YYYY-MM-DD) into the DD/MM/YYYY shape the
 * DateOfBirthField expects. Already-DD/MM/YYYY strings pass through.
 * Blank / invalid stays blank so the field renders the placeholder.
 */
function isoToDob(value: string | null | undefined): string {
  if (!value) return '';
  const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  return value;
}
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { signOutAndGo, supabase } from '@/lib/supabase';
import {
  capitalizeName,
  checkAddressLine,
  checkDateOfBirth,
  checkName,
  checkPassword,
  checkPostalCode,
  checkYear,
  dobToIso,
  firstError,
} from '@/lib/validation';

const GENDER_OPTIONS = ['Male', 'Female', 'Other', 'Prefer not to say'];
const DEGREE_OPTIONS = ['Bachelor', 'Master', 'PhD', 'Other'];

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

type StudentProfile = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  city: string;
  country: string;
  address: string;
  bio: string | null;
  universityName: string;
  fieldOfStudy: string;
  degreeLevel: string;
  enrollmentYear: number | null;
  graduationYear: number | null;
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

export default function EditStudentProfileScreen() {
  // Narrow-web only — at phone-sized browser widths the Privacy +
  // Notification cards were still being capped at 49.5% via
  // `sectionHalf`, which left a chunk of empty space to the right of
  // each card. We detect that here and apply a width:100% override
  // below so both cards behave like every other Section on the page
  // (full-width). Wide web and native are unchanged.
  const { width: viewportWidth } = useWindowDimensions();
  const isNarrowWeb = isWeb && viewportWidth < 900;

  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [pendingSkills, setPendingSkills] = useState<PendingSkill[]>([]);
  const [allSkills, setAllSkills] = useState<Skill[]>([]);

  const [skillSearch, setSkillSearch] = useState('');
  const [newSkill, setNewSkill] = useState('');

  const [hideGuests, setHideGuests] = useState(false);
  const [hideStudents, setHideStudents] = useState(false);
  const [hideOtherUsers, setHideOtherUsers] = useState(false);
  const [inApp, setInApp] = useState(true);
  const [push, setPush] = useState(true);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Phone state, mirroring the signup form / other-user edit page —
  // the canonical "+CCNNNNN" the backend stores is split into
  // calling code + local digits + ISO country code so the split
  // PhoneField widget (prefix chip + national-format input) can render
  // them. Re-seeded from the loaded profile inside loadData below.
  const [phoneCountryCode, setPhoneCountryCode] = useState<string>('');
  const [phoneCallingCode, setPhoneCallingCode] = useState<string>('');
  const [phoneDigits, setPhoneDigits] = useState<string>('');

  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState('');

  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // CV upload + AI generate state. The pdf input is hidden — the user
  // taps the "Upload PDF" pill which clicks it; the AI prompt modal
  // hands a typed brief to /api/cv/generate and writes the returned
  // PDF straight into the cvs Storage bucket.
  const [cvUploading, setCvUploading] = useState(false);
  const cvInputRef = useRef<HTMLInputElement | null>(null);
  const [aiCvOpen, setAiCvOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);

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
        setError(
          'Please sign in to edit your profile.'
        );
        return;
      }

      const headers = { Authorization: `Bearer ${token}` };

      const profileRes = await fetch(`${API_URL}/api/students/me`, { headers });
      if (!profileRes.ok) throw new Error();

      const profileData: StudentProfile = await profileRes.json();
      setProfile(profileData);

      // Seed the split PhoneField from the canonical stored value so
      // the prefix chip is correct the moment the page renders. If
      // the stored value is missing a "+", fall back to the country
      // the user has set on their profile.
      const fallbackCountry = COUNTRIES.find(
        (c) => c.name === (profileData.country || '').trim(),
      );
      const split = splitPhone(profileData.phone, fallbackCountry?.callingCode);
      setPhoneDigits(split.digits);
      setPhoneCallingCode(split.callingCode || (fallbackCountry?.callingCode ?? ''));
      const cc = COUNTRIES.find((c) => c.callingCode === split.callingCode)
        ?? fallbackCountry;
      setPhoneCountryCode(cc?.cca2 ?? '');

      const skillsRes = await fetch(`${API_URL}/api/students/me/skills`, {
        headers,
      });
      if (skillsRes.ok) setSkills(await skillsRes.json());

      const allSkillsRes = await fetch(`${API_URL}/api/skills`);
      if (allSkillsRes.ok) setAllSkills(await allSkillsRes.json());

      // Pending submissions that this student is still waiting on. The
      // backend filters by status = PENDING and submittedBy = me, so
      // approved / rejected rows drop out of this list automatically.
      // Approved rows resurface in `skills` above because the approval
      // handler adds them to user_skills; rejected rows just disappear,
      // which matches the "if rejected it deletes from account too"
      // requirement.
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
        const visRes = await fetch(`${API_URL}/api/students/me/visibility`, {
          headers,
        });
        if (visRes.ok) {
          const v = await visRes.json();
          setHideGuests(!!v.hiddenFromGuests);
          setHideStudents(!!v.hiddenFromStudents);
          setHideOtherUsers(!!v.hiddenFromOtherUsers);
        }
      } catch { /* visibility row may not exist yet */ }

      // Load notification preferences (in-app + push toggles).
      try {
        const prefsRes = await fetch(`${API_URL}/api/notifications/preferences`, {
          headers,
        });
        if (prefsRes.ok) {
          const prefs = await prefsRes.json();
          // Backend returns array of { type, inAppEnabled, pushEnabled }.
          // Use the first preference as a global default if present.
          if (Array.isArray(prefs) && prefs.length > 0) {
            setInApp(prefs.every((p: any) => p.inAppEnabled !== false));
            setPush(prefs.every((p: any) => p.pushEnabled !== false));
          }
        }
      } catch { /* preferences may not exist yet */ }
    } catch {
      setError('Could not load edit profile.');
    } finally {
      setLoading(false);
    }
  };

  const updateField = (field: keyof StudentProfile, value: string) => {
    if (!profile) return;
    // Auto-capitalize name fields as the user types.
    const normalized =
      field === 'firstName' || field === 'lastName'
        ? capitalizeName(value)
        : value;
    setProfile({ ...profile, [field]: normalized });
  };

  const saveChanges = async () => {
    if (!profile) return;

    // Apply the same validations the signup form uses, so a profile
    // edit can never produce a row that wouldn't have been accepted
    // at signup. Previously most of these were wrapped in a
    // `profile.X ? checker(...) : null` truthy-guard which silently
    // allowed saving an empty city / country / address / DOB / year.
    // Now they always validate — matching signup.
    const err = firstError([
      checkName(profile.firstName, 'First name'),
      checkName(profile.lastName, 'Last name'),
      checkAddressLine(profile.universityName || '', 'University name'),
      checkDateOfBirth(profile.dateOfBirth || '', false),
      checkAddressLine(profile.city || '', 'City'),
      profile.country && profile.country.trim()
        ? checkAddressLine(profile.country, 'Country')
        : 'Please pick your country from the list.',
      checkAddressLine(profile.address || '', 'Address'),
      profile.enrollmentYear
        ? checkYear(String(profile.enrollmentYear), 'Enrollment year', 1950)
        : null,
      profile.graduationYear
        ? checkYear(String(profile.graduationYear), 'Graduation year', 1950)
        : null,
      // Phone is optional, but if typed it must validate against the
      // selected country — same rule as the signup form.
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
        // Always send ISO YYYY-MM-DD to the backend regardless of which
        // format the form currently holds (the field can be either when
        // the user just hit reload). Without this conversion Hibernate
        // refuses to parse "31/12/2000" into a LocalDate and the save
        // 400's with the unhelpful "Date should be DD/MM/YYYY".
        dateOfBirth: dobToIso(profile.dateOfBirth),
        gender: profile.gender,
        city: profile.city,
        country: profile.country,
        address: profile.address,
        bio: profile.bio,
        universityName: profile.universityName,
        fieldOfStudy: profile.fieldOfStudy,
        degreeLevel: profile.degreeLevel,
        enrollmentYear: profile.enrollmentYear,
        graduationYear: profile.graduationYear,
        cvUrl: profile.cvUrl,
        avatarUrl: profile.avatarUrl,
      };

      const res = await fetch(`${API_URL}/api/students/me`, {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) throw new Error();

      // Save privacy settings (best-effort — non-blocking on profile save).
      try {
        await fetch(`${API_URL}/api/students/me/visibility`, {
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
      } catch { /* privacy save failed — continue */ }

      // Save notification preferences (in-app/push toggles apply to all
      // notification types). Best-effort: don't block the save. Some types
      // may not have a preference row yet — the backend returns 404 in that
      // case, which we silently ignore.
      try {
        const types = [
          'job_accepted', 'job_request', 'review_received',
          'payment_confirmed', 'account_approved', 'job_rejected',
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
      } catch { /* notif prefs save failed — continue */ }

      notify('Profile saved successfully.');
    } catch {
      notify('Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  // Tap-to-upload avatar — same pattern as business edit-profile.
  // Web: hidden <input type="file"> → upload to Supabase Storage `avatars`
  // bucket → set the public URL on the form state.
  // Native: tells the user to use the web app (expo-image-picker isn't
  // installed, matching how the FilePicker component behaves at signup).
  const onPickAvatar = async () => {
    if (isWeb) {
      avatarInputRef.current?.click();
      return;
    }
    // Native: open the photo picker and upload via lib/nativeUpload.
    if (!profile) return;
    try {
      setAvatarUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        Alert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      const { pickAndUploadImage } = await import('@/lib/nativeUpload');
      const url = await pickAndUploadImage({
        bucket: 'avatars',
        userId,
        filenameTag: 'avatar',
      });
      if (url) {
        setProfile({ ...profile, avatarUrl: url });
      }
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
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        notify('Please sign in again and retry.');
        return;
      }
      const ext = file.name.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.png';
      const path = `${userId}/${Date.now()}-avatar${ext}`;
      const buf = await file.arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('avatars')
        .upload(path, new Uint8Array(buf), {
          contentType: file.type,
          upsert: false,
        });
      if (upErr) {
        notify('Upload failed: ' + (upErr.message || 'please try again.'));
        return;
      }
      const { data } = supabase.storage.from('avatars').getPublicUrl(path);
      setProfile({ ...profile, avatarUrl: data.publicUrl });
    } catch (err: any) {
      notify(err?.message || 'Upload failed. Please try again.');
    } finally {
      setAvatarUploading(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  // ─────────────── CV upload + AI generation ───────────────
  // Tap-to-upload PDF. Both web and native now have working pickers:
  //   • Web: hidden <input type="file" accept="application/pdf">
  //     fires the OS file dialog when the visible card is tapped.
  //   • Native: expo-document-picker opens the system Files /
  //     iCloud Drive / Google Drive picker (via lib/nativeUpload
  //     `pickAndUploadPdf`), uploads the chosen PDF to the cvs
  //     Storage bucket and writes the resulting URL onto the profile.
  // The native path was previously "available on the web app only"
  // per the dialog — that's gone now.
  const onPickCv = async () => {
    if (!profile) return;
    if (isWeb) {
      cvInputRef.current?.click();
      return;
    }
    try {
      setCvUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        Alert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      const { pickAndUploadPdf } = await import('@/lib/nativeUpload');
      const url = await pickAndUploadPdf({
        bucket: 'cvs',
        userId,
        filenameTag: 'cv',
      });
      // null = user cancelled the picker — leave the profile untouched.
      if (!url) return;
      setProfile({ ...profile, cvUrl: url });
    } catch (err: any) {
      Alert.alert(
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
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        notify('Please sign in again and retry.');
        return;
      }
      const path = `${userId}/${Date.now()}-cv.pdf`;
      const buf = await file.arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('cvs')
        .upload(path, new Uint8Array(buf), {
          contentType: 'application/pdf',
          upsert: false,
        });
      if (upErr) {
        notify('Upload failed: ' + (upErr.message || 'please try again.'));
        return;
      }
      const { data } = supabase.storage.from('cvs').getPublicUrl(path);
      setProfile({ ...profile, cvUrl: data.publicUrl });
    } catch (err: any) {
      notify(err?.message || 'Upload failed. Please try again.');
    } finally {
      setCvUploading(false);
      if (cvInputRef.current) cvInputRef.current.value = '';
    }
  };

  /**
   * Calls POST /api/cv/generate with the user's prompt. The backend
   * pulls the profile from the database, sends it + the prompt to
   * OpenAI for grounded copy, renders the response into a PDF, and
   * NOW also uploads the PDF to Supabase Storage server-side using
   * the service-role key — so the upload bypasses storage RLS (the
   * old client-side upload was rejected with "new row violates
   * row-level security policy"). The response is just the public URL.
   */
  const generateCvWithAi = async () => {
    if (!profile) return;
    try {
      setAiGenerating(true);
      const token = await getAccessToken();
      if (!token) {
        notify('Please sign in again and retry.');
        return;
      }
      const res = await fetch(`${API_URL}/api/cv/generate`, {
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
      if (!data?.url) {
        throw new Error('Backend returned no CV URL.');
      }
      setProfile({ ...profile, cvUrl: data.url });
      setAiCvOpen(false);
      setAiPrompt('');
    } catch (err: any) {
      notify(err?.message || 'Could not generate CV. Please try again.');
    } finally {
      setAiGenerating(false);
    }
  };

  // Optimistic sign-out — navigates immediately, clears the local
  // Supabase session synchronously, then invalidates the server
  // session in the background. The previous `await signOut()` made
  // the user wait the full 400-800 ms round-trip before the screen
  // changed, which felt frozen on a flaky network.
  const handleSignOut = () => {
    signOutAndGo(() => router.replace('/' as any));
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

    // Client-side duplicate guard — short-circuit before the network
    // round-trip so the user sees a friendly pink popup instead of
    // a generic failure toast. Checks both the master skills list
    // (already approved) and the user's own pending submissions.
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
        // Same 409-aware split as the post-job page: treat duplicate
        // server responses as a warning, not an error.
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

  const deleteAccount = async () => {
    try {
      const headers = await authHeaders();

      const res = await fetch(`${API_URL}/api/students/me`, {
        method: 'DELETE',
        headers,
      });

      if (!res.ok) throw new Error();

      // Optimistic sign-out after delete — same reasoning as the
      // sidebar sign-out: navigate first, clear local session
      // synchronously, invalidate on the server in the background.
      // This also avoids the SIGNED_IN listener re-routing the
      // now-orphaned user back through /api/auth/me.
      notify('Account deleted.');
      signOutAndGo(() => router.replace('/' as any));
    } catch {
      notify('Could not delete account.');
    }
  };

  const filteredSkills = useMemo(() => {
    if (!skillSearch.trim()) return [];

    return allSkills
      .filter(
        (skill) =>
          skill.name.toLowerCase().includes(skillSearch.toLowerCase()) &&
          !skills.some((s) => s.id === skill.id)
      )
      // Was .slice(0, 5) — user asked for "no limits". Raised to 50
      // so the dropdown still doesn't scroll forever if the user
      // types a single letter and matches half the catalogue, but
      // every realistic search returns its full result set.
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
        // 'handled' lets taps reach child Pressables (like the city
        // autocomplete dropdown rows) without the keyboard dismiss
        // swallowing the first tap. Without this, tapping a city
        // suggestion on mobile only closed the keyboard and never
        // wrote the picked value into the field.
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.page}>
          {/* Back-arrow header — arrow + "Edit Profile" inline on a
              single row, matching the business edit-profile pattern.
              The arrow used to sit on its own line above the heading. */}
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

            <Section icon="person-outline" title="Personal Information">
              {/* Pair name fields in a single row so the section reads as
                  organised pieces, not a long single-column list. */}
              <View style={styles.fieldRow}>
                <Input
                  label="First Name"
                  required
                  hint="Letters only, 2–60 characters."
                  value={profile.firstName}
                  onChangeText={(v) => updateField('firstName', v)}
                />
                <Input
                  label="Last Name"
                  required
                  hint="Letters only, 2–60 characters."
                  value={profile.lastName}
                  onChangeText={(v) => updateField('lastName', v)}
                />
              </View>

              {/* DOB with the tappable mini-calendar — same UX as signup.
                  Stored ISO ("YYYY-MM-DD") values are converted to DD/MM/YYYY
                  for display by isoToDob; the field always emits
                  DD/MM/YYYY back, and the save handler runs dobToIso() so
                  the backend gets ISO. */}
              <DateOfBirthField
                label="Date of Birth"
                value={isoToDob(profile.dateOfBirth)}
                onChangeText={(v) => updateField('dateOfBirth', v)}
                labelStyle={styles.label}
                hintStyle={styles.fieldHint}
              />

              <Text style={styles.label}>Gender</Text>
              <Text style={styles.fieldHint}>Pick one — used in stats only, never shown publicly.</Text>
              {/* Smaller chips with visible spacing between them so
                  the 4 gender options don't sit shoulder-to-shoulder
                  in one cramped row. Uses its own `genderOptions` /
                  `genderOption` styles instead of the shared
                  optionsRow/option that the Degree Level chips use. */}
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

              {/* Country first so the city autocomplete can scope to
                  it AND so the Phone field below inherits the
                  calling-code prefix. */}
              <View style={styles.fieldRow}>
                <View style={styles.inputGroup}>
                  <CountryField
                    label="Country"
                    hint="Pick from the list. Sets your phone prefix."
                    value={profile.country}
                    onSelect={(name, cca2, calling) => {
                      updateField('country', name);
                      // Mirror the signup form: picking a new country
                      // switches the phone prefix to match.
                      if (cca2) setPhoneCountryCode(cca2);
                      if (calling) setPhoneCallingCode(calling);
                    }}
                    labelStyle={styles.label}
                    hintStyle={styles.fieldHint}
                  />
                </View>
                <View style={styles.inputGroup}>
                  <CityField
                    label="City"
                    hint="Type to search — scoped to the country above."
                    countryCode={
                      COUNTRIES.find((c) => c.name === (profile.country || '').trim())
                        ?.cca2
                    }
                    value={profile.city || ''}
                    onChange={(v) => updateField('city', v)}
                    labelStyle={styles.label}
                    hintStyle={styles.fieldHint}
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

            {/* Right column on web — University and Skills stack vertically
                so the eye reads "what you study + the skills it taught you"
                as one group, next to Personal Information on the left. */}
            <View style={styles.rightColumn}>

            <Section icon="school-outline" title="University" style={styles.sectionFullInColumn}>
              <Input
                label="University Name"
                required
                hint="Full name of your university."
                value={profile.universityName || ''}
                onChangeText={(v) => updateField('universityName', v)}
              />
              <Input
                label="Field of Study"
                hint="What you're studying — e.g. Computer Science."
                value={profile.fieldOfStudy || ''}
                onChangeText={(v) => updateField('fieldOfStudy', v)}
              />

              <Text style={styles.label}>Degree Level</Text>
              <Text style={styles.fieldHint}>Pick the level you're currently working toward.</Text>
              {/* Dedicated degree row instead of reusing genderOptions:
                  on mobile we want all 4 chips on ONE line distributed
                  evenly across the University card width (flex:1 per
                  chip), which the gender-wrap layout couldn't do. Web
                  keeps content-sized chips with wrap. */}
              <View style={styles.degreeRow}>
                {DEGREE_OPTIONS.map((d) => (
                  <Pressable
                    key={d}
                    style={[
                      styles.degreeOption,
                      profile.degreeLevel === d && styles.optionActive,
                    ]}
                    onPress={() => updateField('degreeLevel', d)}
                  >
                    <Text
                      style={[
                        styles.degreeOptionText,
                        profile.degreeLevel === d && styles.optionTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {d}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </Section>

          <Section icon="ribbon-outline" title="Skills" style={styles.sectionFullInColumn}>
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

            <Pressable style={styles.addSkillButton} onPress={submitNewSkillForApproval}>
              <Ionicons name="add" size={15} color="#FFFFFF" />
              <Text style={styles.addSkillText}>Submit for Approval</Text>
            </Pressable>
          </Section>
            </View>

          {/* Privacy + Notifications share one full-width row so the page
              ends compactly on web (each takes ~half). On mobile the
              inner sections stack via their flexBasis fallback. On
              narrow web we force each card to 100% width too — the
              49.5% cap looked off because every Section above (Personal
              Info, University, Skills, etc.) was already running full-
              width on the narrow viewport. */}
          <View style={styles.privacyRow}>
            <Section
              icon="eye-off-outline"
              title="Privacy Settings"
              style={[styles.sectionHalf, isNarrowWeb && styles.sectionFullSmallWeb]}
            >
              <ToggleRow title="Hide from Guests" value={hideGuests} onValueChange={setHideGuests} />
              <ToggleRow title="Hide from Students" value={hideStudents} onValueChange={setHideStudents} />
              <ToggleRow title="Hide from Other Users" value={hideOtherUsers} onValueChange={setHideOtherUsers} />
            </Section>

            <Section
              icon="notifications-outline"
              title="Notification Settings"
              style={[styles.sectionHalf, isNarrowWeb && styles.sectionFullSmallWeb]}
            >
              <ToggleRow title="In-App Notifications" value={inApp} onValueChange={setInApp} />
              <ToggleRow title="Push Notifications" value={push} onValueChange={setPush} />
            </Section>
          </View>

            {/* CV section — full-width pink-bordered card. Two CTAs:
                upload an existing PDF, or generate one with AI based
                on a short prompt. Sits right before the action grid
                per the user spec. */}
            <View style={cvStyles.cvCard}>
              <View style={cvStyles.cvHeader}>
                <View style={cvStyles.cvIconBox}>
                  <Ionicons name="document-text" size={16} color="#FF0062" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={cvStyles.cvTitle}>Your CV</Text>
                  <Text style={cvStyles.cvSubtitle}>
                    Upload a PDF you've already made, or let our AI write a
                    fresh CV based on your profile + a one-line brief.
                  </Text>
                </View>
              </View>

              {profile?.cvUrl ? (
                <View style={cvStyles.cvCurrentRow}>
                  <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                  <Text style={cvStyles.cvCurrentText}>
                    A CV is on file.{' '}
                    <Text
                      style={cvStyles.cvCurrentLink}
                      onPress={() => {
                        // OPEN ONLY — never auto-download. Linking
                        // .openURL pushes the URL to Safari / Chrome
                        // (web: new tab; mobile: in-app browser),
                        // which shows the PDF in its native viewer.
                        // The user downloads via the viewer's own
                        // arrow icon (Safari has Save to Files;
                        // mobile share sheets have the same).
                        if (profile?.cvUrl) Linking.openURL(profile.cvUrl);
                      }}
                    >
                      Open
                    </Text>
                  </Text>
                </View>
              ) : (
                <Text style={cvStyles.cvEmptyText}>
                  No CV uploaded yet — pick a PDF or use the AI generator below.
                </Text>
              )}

              <View style={cvStyles.cvButtonRow}>
                <Pressable
                  style={({ pressed }) => [
                    cvStyles.cvUploadBtn,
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
                      <Text style={cvStyles.cvUploadBtnText}>
                        {profile?.cvUrl ? 'Replace with PDF' : 'Upload PDF'}
                      </Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    cvStyles.cvAiBtn,
                    pressed && { opacity: 0.92 },
                    aiGenerating && { opacity: 0.6 },
                  ]}
                  onPress={() => setAiCvOpen(true)}
                  disabled={cvUploading || aiGenerating}
                >
                  <Ionicons name="sparkles" size={15} color="#FFFFFF" />
                  <Text style={cvStyles.cvAiBtnText}>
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

            {/* Action buttons in a 2×2 grid: Save / Change Password on top,
                Log Out / Delete Account on the bottom row. Matches the
                business edit-profile design. */}
            <View style={styles.buttonGrid}>
              <Pressable style={styles.gridSave} onPress={saveChanges} disabled={saving}>
                <Text style={styles.gridSaveText}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Text>
              </Pressable>

              <Pressable style={styles.gridOutline} onPress={() => setChangePasswordOpen(true)}>
                <Text style={styles.gridOutlineText}>Change Password</Text>
              </Pressable>

              <Pressable style={styles.gridSecondary} onPress={handleSignOut}>
                <Text style={styles.gridSecondaryText}>Sign Out</Text>
              </Pressable>

              <Pressable style={styles.gridDanger} onPress={() => setDeleteOpen(true)}>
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

      {/* AI CV prompt modal — collects a one-line brief from the user
          and posts to /api/cv/generate. The button label flips to a
          spinner while the PDF is being built + uploaded. */}
      <AiCvModal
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

/**
 * Pink-and-pink AI CV prompt modal. Two CTAs: Generate (calls the
 * /api/cv/generate endpoint) and Cancel. Renders the same on web and
 * mobile so the experience matches across platforms.
 */
function AiCvModal({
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
      <View style={cvStyles.modalOverlay}>
        <View style={cvStyles.modalCard}>
          <View style={cvStyles.modalHeader}>
            <Ionicons name="sparkles" size={18} color="#FF0062" />
            <Text style={cvStyles.modalTitle}>Generate your CV with AI</Text>
          </View>
          <Text style={cvStyles.modalBody}>
            Tell us in a sentence or two what the CV is for — the role you're
            applying to, the tone you want, anything you want emphasised.
            We'll pull from your profile and ship you back a polished PDF.
          </Text>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            multiline
            placeholder="e.g. CV for an event-management internship, emphasise volunteering & teamwork."
            placeholderTextColor="#9CA3AF"
            style={cvStyles.modalInput}
            editable={!generating}
          />
          <View style={cvStyles.modalActions}>
            <Pressable
              style={({ pressed }) => [
                cvStyles.modalCancel,
                pressed && { opacity: 0.9 },
                generating && { opacity: 0.6 },
              ]}
              onPress={onClose}
              disabled={generating}
            >
              <Text style={cvStyles.modalCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                cvStyles.modalGenerate,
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
                  <Text style={cvStyles.modalGenerateText}>Generate CV</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const cvStyles = StyleSheet.create({
  cvCard: {
    // Span the full width of the form column so the CV section reads
    // as a major surface, not a tucked-away strip — per user request.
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
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  cvAiBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },

  // AI modal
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

/**
 * Pink-accented section card. Same visual language as the rest of the app
 * (registration steps, profile pages, admin user-details). The icon prop
 * is optional so call-sites that haven't been updated still render with
 * a sensible default.
 */
function Section({
  icon = 'pricetag-outline',
  title,
  children,
  style,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
  /** Override flex-basis / width when nesting inside column wrappers. */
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
  value,
  onValueChange,
}: {
  title: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleText}>{title}</Text>
      {/* Wrap the Switch in a pink-contour pill so the OFF state is
          visible on a white background. Native Switch can't carry a
          border directly, so the wrapper gives every toggle a soft
          pink outline that reads as a brand element regardless of
          the platform's default off color. */}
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
    // Match the same rules signup enforces — 8+ chars, 1 uppercase, 1
    // special character, no spaces. Otherwise a user could pick a weaker
    // password through the "change password" flow than they could pick at
    // sign-up.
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
      // Verify current password by re-signing-in. This is the standard way to
      // confirm "you are who you say you are" before changing a password.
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
            style={styles.input}
            secureTextEntry
            value={current}
            onChangeText={setCurrent}
            editable={!busy}
            placeholderTextColor="#A1A1AA"
          />
          <TextInput
            placeholder="New Password"
            style={styles.input}
            secureTextEntry
            value={next}
            onChangeText={setNext}
            editable={!busy}
            placeholderTextColor="#A1A1AA"
          />
          <TextInput
            placeholder="Confirm New Password"
            style={styles.input}
            secureTextEntry
            value={confirm}
            onChangeText={setConfirm}
            editable={!busy}
            placeholderTextColor="#A1A1AA"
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
            Are you sure you want to delete your account? This action cannot be undone.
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFF7FB' },
  scroll: { paddingBottom: 100 },
  page: {
    width: '100%',
    // Wider canvas so two section cards fit side by side on web. The
    // mobile layout drops back to a single column via the section
    // flexBasis below.
    maxWidth: isWeb ? 1180 : undefined,
    alignSelf: 'center',
    // Tighter outer padding on mobile so cards have more usable
    // width — every saved pixel helps the University section fit
    // all 4 degree-level pills on one row without truncation.
    paddingHorizontal: isWeb ? 32 : 14,
    paddingTop: 12,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EDEDF3',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  // Tap target for "go back" — arrow + heading sit together on the
  // same row so the arrow doesn't read as decoration. Mirrors the
  // business edit-profile header layout.
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: 14,
  },
  // Left-aligned title on mobile (was centered, which mismatched
  // every other student-section page). Slightly smaller fontSize so
  // it doesn't feel ballooned on a phone.
  title: {
    // Inline with the back arrow now — no centering, no bottom
    // margin (the backRow handles spacing below the header).
    fontSize: isWeb ? 26 : 20,
    fontWeight: '900',
    color: '#100525',
  },
  // Flex-wrap row container — on web the section cards flow 2-up so
  // the form makes proper use of horizontal space instead of stacking
  // into a long single column. On mobile it collapses to a single
  // column via the section flexBasis 100%. Avatar + buttons span the
  // full width (flexBasis: '100%') so they always sit on their own row.
  //
  // alignItems: 'stretch' on web again. The user wants Personal
  // Information to grow vertically to match the parallel column on
  // its right (University + Skills stacked). With `flex-start` the
  // left card stopped at its content height and left a tall empty
  // strip alongside Skills — visually unbalanced. Stretch makes
  // Personal Info end at the same baseline as Skills's bottom, which
  // is exactly the "personal info container same height as Skills"
  // result the user asked for. Mobile keeps 'stretch' (this is the
  // cross-axis there) so every section card still fills the row.
  card: {
    flexDirection: isWeb ? 'row' : 'column',
    flexWrap: 'wrap',
    backgroundColor: 'transparent',
    padding: 0,
    marginBottom: 20,
    gap: 10,
    alignItems: 'stretch',
  },
  required: { color: '#FF0A6C', fontWeight: '900' },
  fieldHint: {
    // Slightly tighter line-height + margins on mobile so the
    // University section's three label/hint blocks (University
    // Name, Field of Study, Degree Level) stack closer together
    // and leave room for the degree-pills row at the bottom of
    // the card without overlapping Skills below it.
    fontSize: isWeb ? 11 : 10.5,
    color: '#6B7280',
    lineHeight: isWeb ? 16 : 14,
    marginBottom: isWeb ? 6 : 3,
    marginTop: -2,
  },
  changePhotoHint: {
    fontSize: 10,
    color: '#9CA3AF',
    marginTop: 2,
  },
  // Legacy wrap-based row — still used by the Gender selector. The
  // Degree Level chips are now rendered as two explicit `optionRow`
  // blocks below for layout that absolutely cannot break.
  optionsRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignContent: 'flex-start',
    marginBottom: 14,
    rowGap: 8,
  },
  // Deterministic 2-chip row. `gap` separates the two chips
  // horizontally, `flex: 1` on each option makes them share the
  // available width inside the section. Two of these in a column
  // give a rock-solid 2×2 grid that can never overflow the card.
  optionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  // Gender selector — small wrap-friendly chips with visible
  // breathing room between them. Each chip sizes to its content
  // (no flex:1) so "Male" / "Female" / "Other" / "Prefer not to
  // say" don't stretch awkwardly, and the wrap puts a 4-option set
  // on 1-2 rows depending on viewport width.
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
  // Degree-level row — its own style so each platform gets its
  // proper proportions without one dictating the other.
  // WEB: content-sized chips with comfortable padding + readable
  //   text. flexWrap so 4 chips wrap if the card is narrow.
  // MOBILE: 4 chips share the row evenly (flex:1), no wrap.
  //   Padding and font shrunk hard so even "Bachelor" reads in a
  //   ~25 %-of-card-width slot without clipping.
  degreeRow: {
    flexDirection: 'row',
    flexWrap: isWeb ? 'wrap' : 'nowrap',
    gap: isWeb ? 8 : 4,
    marginBottom: isWeb ? 12 : 8,
    marginTop: isWeb ? 0 : 4,
  },
  degreeOption: {
    flex: isWeb ? undefined : 1,
    // Bigger, clearly-readable pills on mobile this time. With the
    // section card's reduced horizontal padding (10 px) and a 4-px
    // gap between chips, each chip on a 360-px screen has ~75 px
    // of space — easily enough for "Bachelor" at fontSize 11 with
    // 4 px of horizontal padding inside.
    paddingVertical: isWeb ? 9 : 8,
    paddingHorizontal: isWeb ? 16 : 4,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  degreeOptionText: {
    fontSize: isWeb ? 13 : 11,
    color: '#555',
    fontWeight: '800',
    textAlign: 'center',
  },
  // Mobile-only spacing helpers used inside the University section
  // so the Field of Study input sits closer to University Name, and
  // the Degree Level label sits closer to Field of Study. Frees up
  // ~30 vertical pixels — exactly what the chip row needs to land
  // inside the card without overlapping the Skills section below.
  uniInputGroupTight: { marginBottom: -4 },
  uniLabelTight: { marginTop: -2, marginBottom: 1 },
  uniHintTight: { marginBottom: 2, marginTop: -2 },
  option: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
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
  // Action buttons sit in their own white card spanning the full row.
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
  // Avatar lives in its own pink-tinted card spanning the full row, so
  // it reads as the page header on both web (full row in the flex-wrap
  // grid) and mobile.
  // Compact avatar strip on mobile so it doesn't dominate the
  // top of the form. Web stays at the larger sizing.
  avatarArea: {
    width: '100%',
    flexBasis: '100%',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FFD8E7',
    paddingVertical: isWeb ? 18 : 14,
    paddingHorizontal: isWeb ? 18 : 14,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  avatar: {
    width: isWeb ? 82 : 64,
    height: isWeb ? 82 : 64,
    borderRadius: isWeb ? 41 : 32,
    marginBottom: 8,
  },
  avatarPlaceholder: {
    width: isWeb ? 82 : 64,
    height: isWeb ? 82 : 64,
    borderRadius: isWeb ? 41 : 32,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  changePhoto: { fontSize: 11, color: '#FF0A6C', fontWeight: '700' },
  // Pink-accented section card. On web each section claims ~49% of
  // the row so two sections sit side by side; mobile falls back to
  // full width. The contour was bumped from a barely-visible #FFE9F2
  // to #FFD8E7 (1.5 px) and a soft pink-tinted shadow added so each
  // card reads as its own surface on a phone instead of fading into
  // the soft-pink page background — fixes the "containers don't feel
  // separated" feedback.
  section: {
    // WEB: 49 % grid + flexGrow so the two side-by-side columns match
    //   each other's height.
    // MOBILE: plain `width: '100%'` with content-sized height. The
    //   flexBasis/flexGrow combo on mobile was confusing RN's layout
    //   engine and making the University card's bottom border
    //   underflow the degree-pills row, which is why the pills
    //   looked like they were overlapping the Skills card below.
    ...(isWeb
      ? { flexBasis: '49%', flexGrow: 1, minWidth: 320 }
      : { width: '100%' }),
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: isWeb ? 14 : 10,
    paddingTop: 14,
    // More bottom padding on mobile so the degree-pills row at the
    // foot of the University card has clear breathing space inside
    // the white card border instead of bumping into the Skills card.
    paddingBottom: isWeb ? 18 : 16,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  /** Variant — section that should always span the full row width
   *  (e.g. Skills with its big chip grid + add-skill form). */
  sectionFull: {
    flexBasis: '100%',
    minWidth: '100%',
  },
  // Right-column wrapper — pairs University + Skills as a stacked
  // column so they sit next to (tall) Personal Information on the left.
  // WEB: 49 % grid via flexBasis. MOBILE: plain `width: '100%'`
  // (flex-basis / flex-grow weren't doing anything useful on mobile
  // and were tangling with the inner section heights).
  rightColumn: {
    ...(isWeb
      ? { flexBasis: '49%', flexGrow: 1, minWidth: 320 }
      : { width: '100%' }),
    flexDirection: 'column',
    // Generous gap so the University + Skills cards never look like
    // they are touching — important on mobile where the degree-pills
    // row sits right at the bottom of the University card.
    gap: 18,
  },
  // Sections nested inside a column wrapper fill the column width
  // instead of trying to hold their flexBasis 49% (which would leave
  // empty space on the right).
  sectionFullInColumn: {
    flexBasis: 'auto',
    width: '100%',
    minWidth: '100%',
  },
  // Privacy + Notification row — both half-width on web, stacked on
  // mobile via flexWrap on the row container. Stretched so both cards
  // share the same height instead of the Notifications half looking
  // visually smaller than Privacy because it has one fewer toggle.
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
    // cards always match in width (previously they could drift apart
    // when one side's content pushed beyond the natural 49%).
    flexBasis: isWeb ? '49.5%' : '100%',
    flexGrow: 1,
    maxWidth: isWeb ? '49.5%' : undefined,
    minWidth: isWeb ? 280 : undefined,
  },
  // Narrow-web override applied on top of sectionHalf. Cancels the
  // 49.5% flexBasis + maxWidth so the Privacy and Notification cards
  // span the full container width on a phone-sized browser window,
  // matching every other Section on this page at that viewport.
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
  // Tighter input spacing — was marginBottom 10 + minHeight 42. The form
  // overall is shorter without losing legibility.
  // Tighter vertical rhythm inside section cards — fields used to
  // breathe with marginBottom:6 plus the input's own height; on a
  // phone that pushed the section card to be very tall. Drop to 2.
  // `flex: 1` makes it share width when used inside a fieldRow (row),
  // and `flexBasis: 'auto'` keeps it at natural HEIGHT so a lone
  // inputGroup inside a column-flex section doesn't accidentally
  // stretch vertically (the source of the user's "empty space below
  // address" complaint).
  inputGroup: {
    // Slightly tighter on mobile so consecutive fields (University
    // Name → Field of Study → Degree Level) pack closer together —
    // user asked specifically for this to free vertical room for
    // the degree pills row at the bottom of the card.
    marginBottom: isWeb ? 2 : 0,
    flex: 1,
    flexBasis: 'auto',
    minWidth: 0,
  },
  // Pair-row helper — puts two Inputs side by side on web (e.g. First /
  // Last Name, Enrollment / Graduation Year). On phone the inner inputs
  // already wrap because each has flex:1 + minWidth.
  // On web, side-by-side; on mobile, stacked so each input gets a
  // proper-width tap target instead of two cramped columns.
  fieldRow: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 10,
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
  // Bio textarea — slightly shorter so the Personal Information
  // section doesn't carry a tall empty box at its end on a phone.
  textarea: { height: 70, paddingTop: 9, textAlignVertical: 'top' },
  skillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  skillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F1F5',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  skillText: { fontSize: 10, color: '#475569', fontWeight: '700' },
  pendingBadge: {
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FF0A6C',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  pendingSkillText: { fontSize: 10, color: '#100525', fontWeight: '800' },
  pendingText: { fontSize: 9, color: '#FF0A6C', fontWeight: '700', marginTop: 2 },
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
  searchSkillText: { fontSize: 12, color: '#100525', fontWeight: '700' },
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
  addSkillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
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
  },
  toggleText: { fontSize: 12, color: '#100525', fontWeight: '700' },
  // Light pink contour around every Switch so the OFF state is
  // visible on the white card background. When ON we deepen the
  // contour so the pill reads as actively "engaged".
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
  saveButton: {
    height: 44,
    backgroundColor: '#FF0A6C',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  saveText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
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
  outlineText: { color: '#FF0A6C', fontSize: 12, fontWeight: '800' },
  logoutButton: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#9CA3AF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  logoutText: { color: '#6B7280', fontSize: 12, fontWeight: '800' },
  deleteButton: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: { color: '#EF4444', fontSize: 12, fontWeight: '800' },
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
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#100525', marginBottom: 14 },
  modalDescription: { fontSize: 12, color: '#4B5563', lineHeight: 18, marginBottom: 18 },
  modalButtons: { flexDirection: 'row', gap: 10, marginTop: 8 },
  cancelModalButton: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelModalText: { color: '#374151', fontWeight: '700', fontSize: 12 },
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
  modalPinkText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22 },
  centerText: { marginTop: 8, fontSize: 12, color: '#6B7280', textAlign: 'center' },
  errorText: { fontSize: 12, color: '#DC2626', textAlign: 'center', marginBottom: 12 },
  retryButton: {
    backgroundColor: '#FF0A6C',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 9,
  },
  retryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
});