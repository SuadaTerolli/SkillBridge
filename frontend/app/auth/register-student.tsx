import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { prettyAlert } from '@/components/PrettyAlert';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import FilePicker from '../../components/FilePicker';
import CountryField from '../../components/CountryField';
import CityField from '../../components/CityField';
import PhoneField, {
  combinePhone,
  validatePhoneForCountry,
} from '../../components/PhoneField';
import type { PendingFile } from '../../lib/uploads';
import {
  capitalizeName,
  checkAddressLine,
  checkDateOfBirth,
  checkEmail,
  checkName,
  checkPassword,
  checkPostalCode,
  checkYear,
  firstError,
} from '../../lib/validation';
import { apiFetch } from '../../lib/api';
import { useEmailTaken } from '../../lib/useEmailTaken';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function RegisterStudentScreen() {
  const [form, setForm] = useState({
    email: '',
    password: '',
    firstName: '',
    lastName: '',
    universityName: '',
    phone: '',          // local digits only — prefix is in callingCode
    callingCode: '',    // e.g. "355" — auto-filled from country
    countryCode: '',    // e.g. "AL"  — used for city scoping + phone validation
    dateOfBirth: '',
    gender: '',
    city: '',
    country: '',        // human-readable name, e.g. "Albania"
    address: '',
    postalCode: '',
    bio: '',
    fieldOfStudy: '',
    degreeLevel: '',
    enrollmentYear: '',
    graduationYear: '',
  });

  // Files chosen by the user. They're saved into AsyncStorage as base64 and
  // uploaded after email confirmation (see app/_layout.tsx).
  const [pendingFiles, setPendingFiles] = useState<Record<string, PendingFile>>({});

  // Tracks whether /api/signup/start is in flight so a double-tap on the
  // "Create my student account" button can't fire two requests. Two
  // concurrent /signup/start calls were the root cause of the
  // ObjectOptimisticLockingFailureException popup the user reported:
  // they raced inside the backend's "delete any pending row for this
  // email" loop, both queued a delete for the same row, the second
  // flush returned row-count 0, Hibernate exploded.
  const [submitting, setSubmitting] = useState(false);

  // Inline email check — debounced, fires as the user types. Backend
  // does ONE round-trip via a native CASE+EXISTS query so the result
  // lands within ~debounce + 100 ms.
  const { taken: emailTaken, available: emailAvailable, checking: checkingEmail } = useEmailTaken(form.email);

  const setFile = (file: PendingFile) =>
    setPendingFiles(prev => ({ ...prev, [file.field]: file }));

  const handleChange = (key: string, value: string) => {
    // Auto-capitalize name fields as the user types so first/last
    // name always start with a capital letter (web + mobile).
    const normalized =
      key === 'firstName' || key === 'lastName' || key === 'surname'
        ? capitalizeName(value)
        : value;
    setForm(prev => ({
      ...prev,
      [key]: normalized,
    }));
  };

  // Multi-step state. The form lives on one route but renders in four
  // logical pages with a progress bar + Next/Back at the bottom. Each
  // step has its own validator so the user can't skip required fields.
  const [step, setStep] = useState(0);
  const STEP_TITLES = [
    'Account',
    'About you',
    'Where you live',
    'Your studies',
  ];

  const showMessage = (message: string) => {
    void prettyAlert({ title: 'Please review this step', message, kind: 'warning' });
  };

  const validateStep = (s: number): string | null => {
    if (s === 0) {
      // Block Next when the inline probe has flagged a duplicate.
      // The pink warning under the email field already explains.
      if (emailTaken) {
        return 'This email is already attached to an account. Please sign in instead.';
      }
      return firstError([
        checkEmail(form.email),
        checkPassword(form.password),
      ]);
    }
    if (s === 1) {
      return firstError([
        checkName(form.firstName, 'First name'),
        checkName(form.lastName, 'Last name'),
        // `false` (not optional) = DOB is required AND must pass the
        // 18+ rule. Previously this was `true` which let users skip
        // DOB entirely or enter an under-18 date and still advance —
        // the second arg controls only whether an EMPTY value passes;
        // the 18-or-older rule always runs once a value is present.
        // The user explicitly asked: "the age should be 18 or higher
        // otherwise dont skip that page". With `false` the Next button
        // blocks until a valid DOB ≥ 18 is entered.
        checkDateOfBirth(form.dateOfBirth, false),
      ]);
    }
    if (s === 2) {
      return firstError([
        form.country ? null : 'Please pick your country from the list.',
        checkAddressLine(form.city, 'City'),
        checkAddressLine(form.address, 'Address'),
        checkPostalCode(form.postalCode, form.country),
        validatePhoneForCountry(
          form.phone,
          form.callingCode,
          form.countryCode,
          true,
        ),
      ]);
    }
    if (s === 3) {
      const baseErr = firstError([
        checkAddressLine(form.universityName, 'University'),
        checkAddressLine(form.fieldOfStudy, 'Field of study'),
        form.degreeLevel ? null : 'Please select your degree level.',
        // `true` (required) on both years — the admin needs them at
        // approval time to compute accountExpiresAt and to know how
        // long the free student year should last, so leaving either
        // blank can no longer slip through. Matches the *
        // marker on the input labels below.
        checkYear(form.enrollmentYear, 'Enrollment year', 1950, true),
        checkYear(form.graduationYear, 'Graduation year', 1950, true),
      ]);
      if (baseErr) return baseErr;
      // Student card photo is required to verify enrolment.
      if (!pendingFiles['studentCardUrl']) {
        return 'Please upload a clear photo of your student card before continuing.';
      }
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) {
      showMessage(err);
      return;
    }
    if (step < STEP_TITLES.length - 1) {
      setStep(step + 1);
      // Scroll-to-top is best-effort: on web it's instant, on native the
      // outer ScrollView's contentOffset reset would require a ref.
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const goBack = () => {
    if (step > 0) {
      setStep(step - 1);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else {
      router.replace('/auth/sign-up');
    }
  };

  // Converts DD/MM/YYYY (from the date picker) to YYYY-MM-DD (Java LocalDate format)
  const toISODate = (ddmmyyyy: string) => {
    if (!ddmmyyyy || !ddmmyyyy.includes('/')) return null;
    const [d, m, y] = ddmmyyyy.split('/');
    if (!d || !m || !y || y.length !== 4) return null;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  };

  const handleSignUp = async () => {
    // Belt-and-braces guard against double-tap. The button itself is
    // disabled while `submitting` is true (see the Pressable below),
    // but a quick second tap can land in the same JS turn before the
    // disabled state propagates — this short-circuit makes the second
    // call a no-op.
    if (submitting) return;
    const err = firstError([
      checkEmail(form.email),
      checkPassword(form.password),
      checkName(form.firstName, 'First name'),
      checkName(form.lastName, 'Last name'),
      checkAddressLine(form.universityName, 'University'),
      checkAddressLine(form.fieldOfStudy, 'Field of study'),
      form.degreeLevel ? null : 'Please select your degree level.',
      form.country ? null : 'Please pick your country from the list.',
      checkAddressLine(form.city, 'City'),
      checkAddressLine(form.address, 'Address'),
      checkPostalCode(form.postalCode, form.country),
      validatePhoneForCountry(form.phone, form.callingCode, form.countryCode, true),
      // Belt-and-braces re-check at final submit: DOB is required AND
      // must be ≥18. Matches the step-1 validation; passing `false` here
      // means an empty value also fails, so the user can never submit
      // without one even if they somehow navigated back/forward in a
      // way that bypassed the step-1 gate.
      checkDateOfBirth(form.dateOfBirth, false),
      // Same belt-and-braces for the year fields — required at final
      // submit so the admin always has the dates needed to compute
      // accountExpiresAt at approval time.
      checkYear(form.enrollmentYear, 'Enrollment year', 1950, true),
      checkYear(form.graduationYear, 'Graduation year', 1950, true),
    ]);
    if (err) {
      showMessage(err);
      return;
    }
    // Student card photo is required — admins use it to verify enrolment
    // before approving the account.
    if (!pendingFiles['studentCardUrl']) {
      showMessage('Please upload a clear photo of your student card before continuing.');
      return;
    }
    setSubmitting(true);
    try {
      const registration = {
        email: form.email,                  // user-typed email (no alias)
        authProvider: 'email',
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        // Combine prefix + digits into canonical "+CCNNNN" before sending.
        phone: combinePhone(form.callingCode, form.phone),
        dateOfBirth: toISODate(form.dateOfBirth),
        gender: form.gender || null,
        city: form.city,
        country: form.country,
        address: form.address,
        postalCode: form.postalCode,
        bio: form.bio || null,
        universityName: form.universityName,
        studentCardUrl: null,
        fieldOfStudy: form.fieldOfStudy,
        degreeLevel: form.degreeLevel,
        enrollmentYear: form.enrollmentYear ? Number(form.enrollmentYear) : null,
        graduationYear: form.graduationYear ? Number(form.graduationYear) : null,
        cvUrl: null,
      };

      // AsyncStorage holds ONLY the email + the file metadata we need to
      // upload later (not the base64 file bodies). Browsers cap
      // localStorage at ~5 MB, and a single student-card photo as base64
      // can easily eat all of it — that's exactly the "quota has been
      // exceeded" popup the user kept seeing on web. The base64 bodies
      // live in component state for the duration of the page; if the
      // user reloads before the upload runs, they re-pick the file.
      try {
        await AsyncStorage.setItem('pendingRegistration', JSON.stringify({
          userType: 'student',
          email: form.email,
          // Persist file metadata (name + bucket + field) only — no base64.
          pendingFileMeta: Object.values(pendingFiles).map((f) => ({
            bucket: f.bucket,
            field: f.field,
            name: f.name,
            mimeType: f.mimeType,
          })),
        }));
      } catch (storageError: any) {
        // Even the trimmed metadata payload should fit, but if some
        // browser still complains we swallow the error rather than
        // letting "QuotaExceededError" bubble up to the user as
        // "The quota has been exceeded". The metadata is non-essential —
        // the signup itself only needs the apiFetch call below.
        console.warn('pendingRegistration storage skipped:', storageError?.message);
      }

      // Pay-first signup — backend stores the form in pending_signups, sends
      // a confirmation email, NOTHING is created in Supabase auth.users yet.
      // Files are uploaded straight to Supabase Storage from the email-
      // confirmation landing AFTER the admin approves and the auth user
      // actually exists. We keep the picked files in component state
      // (pendingFiles) so a quick reload doesn't lose them, but they
      // never go into localStorage.
      // Inline file uploads in the same POST as the form data. The
      // student card photo, optional CV, and optional avatar travel
      // inside the request body as base64 so the backend can upload
      // them to Supabase Storage and patch the URLs into the
      // registration_json IN THE SAME TRANSACTION as the pending_signups
      // INSERT. That way the moment the row is saved, registration_json
      // already contains the studentCardUrl, and the admin review page
      // sees the file on its very first load — no race window, no
      // second round-trip, no "the second call didn't fire" failure
      // mode. Previous two-step design (separate /upload-document call)
      // had two ways to silently fail (the second call never happens
      // OR its transaction commits too late) and the user reported the
      // admin still saw "Not provided" even after a fresh signup.
      const pendingFilesPayload = Object.values(pendingFiles).map((f) => ({
        bucket: f.bucket,
        field: f.field,
        name: f.name,
        mimeType: f.mimeType,
        base64: f.base64,
      }));
      // Loud breadcrumb in the browser console so if the upload misses
      // again we can spot whether the frontend even sent the file. Open
      // DevTools → Console before submitting and watch for these lines.
      console.log(
        '[signup] POST /api/signup/start with',
        pendingFilesPayload.length,
        'inline pendingFile(s):',
        pendingFilesPayload.map((f) => `${f.field}(${f.bucket})`).join(', '),
      );

      const startResp = await apiFetch('/api/signup/start', {
        method: 'POST',
        body: JSON.stringify({
          email: form.email,
          password: form.password,
          userType: 'student',
          registration,
          pendingFiles: pendingFilesPayload,
        }),
      });

      console.log(
        '[signup] /api/signup/start returned',
        {
          ok: startResp?.ok,
          emailSent: startResp?.emailSent,
          token: startResp?.token,
          uploadedFiles: startResp?.uploadedFiles,
          failedFiles: startResp?.failedFiles,
        },
      );

      // Cross-check: every file the frontend sent in pendingFiles MUST
      // come back in the backend's `uploadedFiles` array. If anything's
      // missing — either because the request body got truncated, the
      // base64 was rejected, or Supabase Storage refused the upload —
      // we surface a precise, actionable popup BEFORE navigating to
      // /email/check-email so the user knows immediately and isn't
      // surprised by "Not provided" on the admin review page later.
      const expectedFields = pendingFilesPayload.map((f) => f.field);
      const uploadedFromServer: string[] = Array.isArray(startResp?.uploadedFiles)
        ? startResp.uploadedFiles
        : [];
      const failedFromServer: { field: string; reason: string }[] = Array.isArray(
        startResp?.failedFiles,
      )
        ? startResp.failedFiles
        : [];
      const missing = expectedFields.filter((f) => !uploadedFromServer.includes(f));
      if (missing.length > 0) {
        const labelFor = (field: string) =>
          field === 'studentCardUrl'
            ? 'student card photo'
            : field === 'cvUrl'
            ? 'CV'
            : field === 'avatarUrl'
            ? 'profile photo'
            : field;
        const failureLookup = new Map(
          failedFromServer.map((f) => [f.field, f.reason]),
        );
        const list = missing
          .map((f) => `• ${labelFor(f)} — ${failureLookup.get(f) ?? 'no response from upload'}`)
          .join('\n');
        await prettyAlert({
          title: "Some files didn't upload",
          message:
            'Your signup was saved, but one or more documents didn\'t reach our servers and will show as "Not provided" to the admin:\n\n' +
            list +
            '\n\nYou can re-upload them from your profile once the admin approves your account. If this keeps happening, check the file size (max 50 MB) and try a different photo.',
          kind: 'warning',
        });
      }

      // The backend returns { ok, email, token, emailSent, message, emailError? }.
      // If SMTP failed (Gmail rate-limited, bad app password, recipient
      // domain rejected, etc.) we DON'T want to silently navigate to
      // "Check your inbox" — the user would refresh that empty inbox
      // forever. Surface a friendly warning so they know to use the
      // Resend link, then send them onward anyway because the pending
      // signup row IS created and the resend endpoint can retry.
      if (startResp && startResp.emailSent === false) {
        await prettyAlert({
          title: "We couldn't send the email",
          message:
            (startResp.message as string) ||
            'Your signup was saved, but the confirmation email didn\'t go out. Tap "Resend link" on the next page to try again.',
          kind: 'warning',
        });
      }

      router.push('/email/check-email');
    } catch (err: any) {
      await AsyncStorage.removeItem('pendingRegistration').catch(() => {});
      // Re-write any QuotaExceededError / quota text into a friendly
      // message — the user explicitly asked never to see "quota" again.
      const raw = String(err?.message ?? '');
      const isQuota = /quota|QuotaExceeded|storage/i.test(raw);
      showMessage(
        isQuota
          ? 'Something went wrong sending your registration. Please try again.'
          : raw || 'Something went wrong. Please try again.',
      );
    } finally {
      // Always re-enable the button — on success the user is already
      // navigated away (so this state never paints), on failure they
      // need to be able to fix the form and resubmit.
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.page}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressedSmall,
            ]}
            onPress={() => router.replace('/auth/sign-up')}
          >
            <Ionicons name="chevron-back" size={26} color="#FF0A6C" />
          </Pressable>

          <View style={styles.content}>
           <View style={styles.formSheet}>
            {/* Pink-tinted greeting chip + bigger headline, so the page
                feels like an inviting product onboarding instead of a
                tax form. The headline now changes per step so the user
                knows what they're filling in. */}
            <View style={styles.headerStrip}>
              <View style={styles.headerChip}>
                <Ionicons name="school-outline" size={13} color={PINK} />
                <Text style={styles.headerChipText}>
                  Student sign-up · Step {step + 1} of {STEP_TITLES.length}
                </Text>
              </View>
              <Text style={styles.title}>{STEP_TITLES[step]}</Text>
              <Text style={styles.titleSubtitle}>
                {step === 0
                  ? 'Pick the email and password you\'ll sign in with.'
                  : step === 1
                  ? 'A few details so people know who you are.'
                  : step === 2
                  ? 'Where you\'re based — we use it to scope city suggestions and phone format.'
                  : 'University details + your student card so admins can verify enrolment.'}
              </Text>
              <Text style={styles.requiredText}>* Required field</Text>

              {/* Progress bar — four pills, current step highlighted. */}
              <View style={styles.stepBar}>
                {STEP_TITLES.map((label, i) => (
                  <View key={label} style={{ flex: 1, gap: 4 }}>
                    <View
                      style={[
                        styles.stepBarSegment,
                        i <= step && styles.stepBarSegmentDone,
                      ]}
                    />
                    <Text
                      style={[
                        styles.stepBarLabel,
                        i === step && styles.stepBarLabelActive,
                      ]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.form}>
              {/* ── 1. Account credentials ── */}
              {step === 0 ? (
              <Section icon="key-outline" title="Account">
                <Field
                  label="Email (university email)"
                  required
                  placeholder="e.g. name@epoka.edu.al"
                  value={form.email}
                  onChangeText={(text: string) => handleChange('email', text)}
                />
                {/* Inline availability status — three states:
                    checking → small grey spinner-style hint
                    taken    → red box with "already attached" copy
                    available→ green box with checkmark ("Available")
                    so the user can SEE the probe is running and
                    landing within a fraction of a second. */}
                {emailTaken ? (
                  <View style={styles.emailTakenBox}>
                    <Ionicons name="alert-circle" size={14} color="#DC2626" />
                    <Text style={styles.emailTakenText}>
                      This email is already attached to an account. Try{' '}
                      <Text
                        style={styles.emailTakenLink}
                        onPress={() => router.replace('/auth/sign-in')}
                      >
                        signing in
                      </Text>{' '}
                      or use Forgot password.
                    </Text>
                  </View>
                ) : emailAvailable ? (
                  <View style={styles.emailAvailableBox}>
                    <Ionicons name="checkmark-circle" size={14} color="#16A34A" />
                    <Text style={styles.emailAvailableText}>
                      Available — looks good!
                    </Text>
                  </View>
                ) : checkingEmail ? (
                  <Text style={styles.emailCheckingText}>Checking…</Text>
                ) : null}

                <Field
                  label="Password"
                  required
                  hint="At least 8 characters, including 1 uppercase letter and 1 special character (! @ # $ %…)."
                  placeholder="e.g. Skill!Bridge2026"
                  secure
                  value={form.password}
                  onChangeText={(text: string) => handleChange('password', text)}
                />
              </Section>
              ) : null}

              {/* ── 2. Identity ── */}
              {step === 1 ? (
              <Section icon="person-outline" title="About you">
                <View style={styles.row}>
                  <Field
                    label="First Name"
                    required
                    hint="First name only."
                    placeholder="e.g. Viola"
                    half
                    value={form.firstName}
                    onChangeText={(text: string) =>
                      handleChange('firstName', text)
                    }
                  />

                  <Field
                    label="Last Name"
                    required
                    hint="One last name only. No spaces."
                    placeholder="e.g. Zeneli"
                    half
                    value={form.lastName}
                    onChangeText={(text: string) =>
                      handleChange('lastName', text)
                    }
                  />
                </View>

                <DateOfBirthField
                  label="Date of Birth"
                  required
                  placeholder="DD/MM/YYYY"
                  value={form.dateOfBirth}
                  onChangeText={(text: string) =>
                    handleChange('dateOfBirth', text)
                  }
                />

                <SelectField
                  label="Gender"
                  placeholder="Select gender"
                  options={['male', 'female', 'other', 'prefer_not_to_say']}
                  value={form.gender}
                  onSelect={(val: string) => handleChange('gender', val)}
                />

                <View style={styles.bioBox}>
                  <Text style={styles.label}>Bio</Text>
                  <TextInput
                    style={styles.bioInput}
                    placeholder="Tell us about yourself..."
                    placeholderTextColor="#A0A4B0"
                    multiline
                    textAlignVertical="top"
                    value={form.bio}
                    onChangeText={(text: string) => handleChange('bio', text)}
                  />
                </View>

                <FilePicker
                  label="Profile Photo (optional)"
                  bucket="avatars"
                  field="avatarUrl"
                  accept="image/*"
                  icon="person-outline"
                  onSelected={setFile}
                />
              </Section>
              ) : null}

              {/* ── 3. Location ── */}
              {step === 2 ? (
              <Section icon="location-outline" title="Where you live">
                {/* labelStyle / hintStyle make the Country and City
                    field titles use the same NexaXBold font as every
                    other field on this page (Address, Postal Code,
                    Phone, etc.) — without them those two fields
                    rendered in the system font and looked out of
                    family. */}
                <CountryField
                  label="Country"
                  required
                  hint="Pick your country from the list. We'll auto-fill your phone prefix and scope city suggestions to it."
                  value={form.country}
                  onSelect={(name, cca2, calling) => {
                    setForm((prev) => ({
                      ...prev,
                      country: name,
                      countryCode: cca2,
                      callingCode: calling,
                      city: prev.countryCode === cca2 ? prev.city : '',
                    }));
                  }}
                  labelStyle={styles.label}
                  hintStyle={styles.hint}
                />

                <CityField
                  label="City"
                  required
                  hint="Start typing — suggestions are scoped to your selected country."
                  countryCode={form.countryCode}
                  value={form.city}
                  onChange={(name) => handleChange('city', name)}
                  labelStyle={styles.label}
                  hintStyle={styles.hint}
                />

                <Field
                  label="Address"
                  required
                  placeholder="Street, building, apartment…"
                  value={form.address}
                  onChangeText={(text: string) => handleChange('address', text)}
                />

                <Field
                  label="Postal Code"
                  required
                  hint={
                    form.country === 'Albania'
                      ? 'Albanian postal codes are exactly 4 digits (e.g. 1001).'
                      : 'Use the format your country expects.'
                  }
                  placeholder={form.country === 'Albania' ? 'e.g. 1001' : 'e.g. 1001'}
                  value={form.postalCode}
                  onChangeText={(text: string) =>
                    handleChange('postalCode', text)
                  }
                />

                {/* Phone is rendered AFTER country so the country prefix is
                    already set when the user types their number.
                    labelStyle/hintStyle force the field's label and hint
                    to use the same NexaXBold font as every other label
                    in this form — without the overrides PhoneField's
                    internal styles fall back to the system font and the
                    "Phone" title reads in a different typeface than
                    "Address" / "Postal Code" / etc. directly above. */}
                <PhoneField
                  label="Phone"
                  hint="Your country code is filled in based on your selection above. Type your local number — we'll check the format for that country automatically."
                  countryCode={form.countryCode}
                  callingCode={form.callingCode}
                  value={form.phone}
                  onChange={(digits) => handleChange('phone', digits)}
                  labelStyle={styles.label}
                  hintStyle={styles.hint}
                />
              </Section>
              ) : null}

              {/* ── 4. Education ── */}
              {step === 3 ? (
              <Section icon="school-outline" title="Studies">
                <Field
                  label="University Name"
                  required
                  placeholder="Enter your university"
                  value={form.universityName}
                  onChangeText={(text: string) =>
                    handleChange('universityName', text)
                  }
                />

                <FilePicker
                  label="Student Card Photo"
                  required
                  bucket="student-cards"
                  field="studentCardUrl"
                  accept="image/*"
                  icon="camera-outline"
                  large
                  onSelected={setFile}
                />

                <Field
                  label="Field of Study"
                  required
                  placeholder="e.g. Computer Science"
                  value={form.fieldOfStudy}
                  onChangeText={(text: string) =>
                    handleChange('fieldOfStudy', text)
                  }
                />

                <SelectField
                  label="Degree Level"
                  required
                  placeholder="Select degree level"
                  /* These values must match the backend DegreeLevel enum. */
                  options={['associate', 'bachelor', 'master', 'phd']}
                  value={form.degreeLevel}
                  onSelect={(val: string) => handleChange('degreeLevel', val)}
                />

                <View style={styles.row}>
                  <Field
                    label="Enrollment Year"
                    required
                    placeholder="2020"
                    half
                    value={form.enrollmentYear}
                    onChangeText={(text: string) =>
                      handleChange('enrollmentYear', text)
                    }
                  />

                  <Field
                    label="Graduation Year"
                    required
                    placeholder="2024"
                    half
                    value={form.graduationYear}
                    onChangeText={(text: string) =>
                      handleChange('graduationYear', text)
                    }
                  />
                </View>

                <FilePicker
                  label="CV (optional)"
                  bucket="cvs"
                  field="cvUrl"
                  /* PDF or Word doc — both are accepted */
                  accept="application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
                  icon="document-attach-outline"
                  onSelected={setFile}
                />
                {/* Gentle prompt: skipping is fine — the user can come
                    back later and generate one with AI from their
                    profile in two taps. */}
                <View style={styles.cvAiHint}>
                  <Ionicons name="sparkles" size={13} color="#FF0062" />
                  <Text style={styles.cvAiHintText}>
                    No CV yet? Skip this step — once you're in, head to{' '}
                    <Text style={styles.cvAiHintStrong}>Edit profile</Text>{' '}
                    and tap{' '}
                    <Text style={styles.cvAiHintStrong}>Generate with AI ✨</Text>
                    {' '}to build one in seconds from your profile.
                  </Text>
                </View>
              </Section>
              ) : null}

              {/* Step nav — Back + Next on intermediate steps,
                  Back + Create account on the last step. The Sign Up
                  link below stays at the bottom of every step so the
                  user can switch flows at any time. */}
              <View style={styles.stepNavRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.stepBackButton,
                    pressed && styles.pressedButton,
                  ]}
                  onPress={goBack}
                >
                  <Ionicons name="chevron-back" size={16} color={PINK} />
                  <Text style={styles.stepBackText}>
                    {step === 0 ? 'Change role' : 'Back'}
                  </Text>
                </Pressable>

                {step < STEP_TITLES.length - 1 ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.signUpButton,
                      styles.stepNextButton,
                      pressed && styles.pressedButton,
                    ]}
                    onPress={goNext}
                  >
                    <Text style={styles.signUpText}>Next</Text>
                    <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
                  </Pressable>
                ) : (
                  <Pressable
                    style={({ pressed }) => [
                      styles.signUpButton,
                      styles.stepNextButton,
                      (pressed || submitting) && styles.pressedButton,
                      submitting && { opacity: 0.6 },
                    ]}
                    onPress={handleSignUp}
                    // Hard-disable the button while submitting so a
                    // double-tap can't fire two /signup/start requests.
                    disabled={submitting}
                  >
                    {submitting ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.signUpText}>Creating account…</Text>
                      </>
                    ) : (
                      <Text style={styles.signUpText}>Create my student account</Text>
                    )}
                  </Pressable>
                )}
              </View>

              <Pressable onPress={() => router.push('/auth/sign-in')}>
                <Text style={styles.loginText}>
                  Already have an account?{' '}
                  <Text style={styles.loginLink}>Sign In</Text>
                </Text>
              </Pressable>
            </View>
           </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Pink-accented section card — same visual language as the admin user
 *  details page. Wraps a group of related fields so the form reads as a
 *  short list of small sections rather than one long contract. */
function Section({
  icon,
  title,
  children,
}: {
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={16} color={PINK} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function RequiredStar() {
  return <Text style={styles.star}> *</Text>;
}

function Field({
  label,
  required,
  placeholder,
  secure,
  half,
  value,
  onChangeText,
  hint,
}: {
  label: string;
  required?: boolean;
  placeholder: string;
  secure?: boolean;
  half?: boolean;
  value?: string;
  onChangeText?: (text: string) => void;
  /** Small grey explainer shown right under the label. */
  hint?: string;
}) {
  const [focused, setFocused] = useState(false);
  // Password reveal toggle — when `secure` is true, an eye icon sits at
  // the right edge of the input and flips the field between hidden
  // bullets and plain text. Defaults to hidden (the typical pattern).
  const [revealPassword, setRevealPassword] = useState(false);
  const showAsPassword = !!secure && !revealPassword;

  return (
    <View style={[styles.field, half && styles.halfField]}>
      <Text style={styles.label}>
        {label}
        {required && <RequiredStar />}
      </Text>

      {!!hint && <Text style={styles.hint}>{hint}</Text>}

      {secure ? (
        // Password field — wrap the input + an eye-toggle button in a
        // row so the eye sits on the right edge of the pill without
        // overlapping the typed text. The TextInput gets the focused
        // border on the wrapping row, not on itself, so the contour
        // animates around both children.
        <View style={[styles.passwordWrap, focused && styles.focusedInput]}>
          <TextInput
            style={styles.passwordInput}
            placeholder={placeholder}
            placeholderTextColor="#A0A4B0"
            secureTextEntry={showAsPassword}
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoCapitalize="none"
            autoCorrect={false}
            // textContentType="password" lets the OS surface stronger
            // password suggestions and keychain integration on iOS.
            textContentType="password"
          />
          <Pressable
            style={({ pressed }) => [
              styles.passwordEye,
              pressed && { opacity: 0.7 },
            ]}
            onPress={() => setRevealPassword((v) => !v)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={revealPassword ? 'Hide password' : 'Show password'}
          >
            <Ionicons
              name={revealPassword ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color="#FF0A6C"
            />
          </Pressable>
        </View>
      ) : (
        <TextInput
          style={[styles.input, focused && styles.focusedInput]}
          placeholder={placeholder}
          placeholderTextColor="#A0A4B0"
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      )}
    </View>
  );
}

function DateOfBirthField({
  label,
  required,
  placeholder,
  value,
  onChangeText,
}: {
  label: string;
  required?: boolean;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date().getMonth());
  const [year, setYear] = useState('2004');

  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  const selectedYear = Number(year) || 2004;
  const daysInMonth = new Date(selectedYear, month + 1, 0).getDate();
  const days = Array.from({ length: daysInMonth }, (_, index) => index + 1);

  const selectDay = (day: number) => {
    const formattedDay = String(day).padStart(2, '0');
    const formattedMonth = String(month + 1).padStart(2, '0');

    onChangeText(`${formattedDay}/${formattedMonth}/${selectedYear}`);
    setOpen(false);
  };

  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required && <RequiredStar />}
      </Text>

      <View style={styles.dobInputBox}>
        <TextInput
          style={styles.dobInput}
          placeholder={placeholder}
          placeholderTextColor="#A0A4B0"
          value={value}
          onChangeText={onChangeText}
          keyboardType="numeric"
        />

        <Pressable onPress={() => setOpen(!open)}>
          <Ionicons name="calendar-outline" size={20} color={PINK} />
        </Pressable>
      </View>

      {open && (
        <View style={styles.miniCalendar}>
          <View style={styles.calendarTop}>
            <View style={styles.monthsRow}>
              {months.map((item, index) => (
                <Pressable
                  key={item}
                  style={[
                    styles.smallMonth,
                    month === index && styles.activeSmallMonth,
                  ]}
                  onPress={() => setMonth(index)}
                >
                  <Text
                    style={[
                      styles.smallMonthText,
                      month === index && styles.activeSmallMonthText,
                    ]}
                  >
                    {item}
                  </Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              style={styles.smallYearInput}
              value={year}
              onChangeText={setYear}
              keyboardType="numeric"
              maxLength={4}
            />
          </View>

          <View style={styles.smallDaysGrid}>
            {days.map(day => (
              <Pressable
                key={day}
                style={styles.smallDay}
                onPress={() => selectDay(day)}
              >
                <Text style={styles.smallDayText}>{day}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

function SelectField({
  label, required, placeholder, options = [], value, onSelect, hint,
}: {
  label: string; required?: boolean; placeholder: string;
  options?: string[]; value?: string; onSelect?: (val: string) => void;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}{required && <RequiredStar />}</Text>
      {!!hint && <Text style={styles.hint}>{hint}</Text>}
      <Pressable style={styles.selectInput} onPress={() => setOpen(o => !o)}>
        <Text style={value ? styles.selectValue : styles.selectPlaceholder}>
          {value || placeholder}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#A0A4B0" />
      </Pressable>
      {open && (
        <View style={styles.dropdownList}>
          {options.map(opt => (
            <Pressable key={opt} style={styles.dropdownItem}
              onPress={() => { onSelect?.(opt); setOpen(false); }}>
              <Text style={[styles.dropdownText, value === opt && styles.dropdownSelected]}>
                {opt}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function UploadBox({
  label,
  required,
  icon,
  title,
  subtitle,
  large,
}: {
  label: string;
  required?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  large?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required && <RequiredStar />}
      </Text>

      <Pressable
        style={({ pressed }) => [
          styles.uploadBox,
          large && styles.largeUploadBox,
          pressed && styles.pressedSmall,
        ]}
      >
        <View style={styles.uploadIcon}>
          <Ionicons name={icon} size={large ? 28 : 23} color={PINK} />
        </View>

        <Text style={styles.uploadTitle}>{title}</Text>

        {!!subtitle && <Text style={styles.uploadSubtitle}>{subtitle}</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  scroll: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  scrollContent: {
    flexGrow: 1,
    paddingBottom: 60,
  },

  // Soft pink page background — same family as the welcome / sign-up
  // pages so the registration flow feels like one continuous journey
  // instead of dropping into a different visual mode.
  page: {
    flex: 1,
    width: '100%',
    backgroundColor: '#FFF7FB',
    paddingHorizontal: 22,
    paddingTop: 70,
    paddingBottom: 40,
  },

  content: {
    width: '100%',
    // Wider on web so each step fills more of the screen instead of
    // hugging a narrow column in the middle.
    maxWidth: isWeb ? 920 : 560,
    alignSelf: 'center',
  },

  // The form-sheet wraps the whole step content in one big white card.
  // Pink border + soft pink shadow tie it to the rest of the app's
  // visual language.
  formSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    paddingHorizontal: isWeb ? 36 : 16,
    paddingVertical: isWeb ? 32 : 18,
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.06,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },

  backButton: {
    position: 'absolute',
    top: 18,
    left: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EFEFF4',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },

  title: {
    marginTop: 6,
    fontSize: 26,
    lineHeight: 32,
    fontFamily: FONT,
    color: '#111827',
  },

  requiredText: {
    marginTop: 8,
    marginBottom: 18,
    fontSize: 13,
    fontFamily: FONT,
    color: PINK,
  },

  /* ── New section-card layout ── */
  // Header strip at the very top — chip + title + subtitle. Gives the
  // page a real visual lead instead of dropping the user straight into
  // a wall of inputs.
  headerStrip: {
    marginTop: 6,
    marginBottom: 18,
    gap: 8,
  },
  headerChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  headerChipText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 11,
  },
  titleSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    fontFamily: FONT,
  },
  // Sections are flat inside the form-sheet — just a header strip with
  // a pink-icon tile and a bottom divider. No extra border so they don't
  // look like stacked cards on top of the white sheet.
  sectionCard: {
    backgroundColor: 'transparent',
    borderRadius: 0,
    paddingHorizontal: 0,
    paddingVertical: 4,
    borderWidth: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  sectionIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFE4EE',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#100525',
    fontFamily: FONT,
  },
  sectionBody: { gap: 14 },

  /* Progress bar — one segment per step, current step in solid pink. */
  stepBar: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  stepBarSegment: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#ECECF2',
  },
  stepBarSegmentDone: {
    backgroundColor: PINK,
  },
  stepBarLabel: {
    fontSize: 10,
    color: '#9CA3AF',
    fontWeight: '700',
    fontFamily: FONT,
    textAlign: 'center',
  },
  stepBarLabelActive: {
    color: PINK,
    fontWeight: '900',
  },

  /* Step nav (Back + Next/Submit) at the bottom of each step. On WEB the
   * two buttons sit side-by-side; on MOBILE we stack them vertically so
   * the "Create my student account" label has the full row width and
   * doesn't wrap into a clipped two-line stub inside a fixed-height
   * pill. Same fix applied to all three register-* screens. */
  stepNavRow: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 10,
    marginTop: 4,
  },
  // Soft-pink CV-AI hint under the CV picker. Lets users know skipping
  // is fine — they can generate one from their profile after signing
  // in. Same family as the rest of the pink-and-pink page chrome.
  cvAiHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FFD8E7',
    backgroundColor: '#FFF0F6',
    marginTop: 6,
  },
  cvAiHintText: {
    flex: 1,
    color: '#7A1244',
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  cvAiHintStrong: { color: '#FF0062', fontWeight: '900' },
  stepBackButton: {
    flex: isWeb ? 1 : undefined,
    width: isWeb ? undefined : '100%',
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PINK,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  stepBackText: {
    color: PINK,
    fontSize: 13,
    fontFamily: FONT,
    fontWeight: '900',
    textAlign: 'center',
  },
  stepNextButton: {
    flex: isWeb ? 1 : undefined,
    width: isWeb ? undefined : '100%',
    marginTop: 0,
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    gap: 6,
  },

  form: {
    width: '100%',
    // Wider gap between section cards to give them breathing room.
    gap: 14,
  },

  // Inline "this email already has an account" warning rendered
  // beneath the email field once the debounced backend check
  // reports back. Soft-red palette so it reads as a warning
  // without screaming.
  emailTakenBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: -2,
    marginBottom: 8,
  },
  emailTakenText: {
    flex: 1,
    color: '#7F1D1D',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  emailTakenLink: {
    color: '#FF0A6C',
    fontWeight: '900',
  },
  emailCheckingText: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '700',
    marginTop: -2,
    marginBottom: 8,
  },
  // Green confirmation pill — soft success palette so it reads as
  // "yes you're good to keep typing" without competing with the rest
  // of the form for attention.
  emailAvailableBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E8F9EF',
    borderWidth: 1,
    borderColor: '#A7E3BD',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: -2,
    marginBottom: 8,
  },
  emailAvailableText: {
    flex: 1,
    color: '#0F5132',
    fontSize: 12,
    fontWeight: '800',
  },

  row: {
    flexDirection: 'row',
    gap: 10,
  },

  field: { width: '100%' },

  halfField: { flex: 1 },

  label: {
    marginBottom: 6,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FONT,
    // Force-bold so labels look consistent across iOS / Android / web even
    // if the NexaXBold font fails to load and the system falls back. The
    // user reported "some yes some no" — that's the font-fallback variance.
    fontWeight: '700',
    color: '#111827',
  },

  star: { color: PINK },

  hint: {
    marginTop: -2,
    marginBottom: 6,
    fontSize: 11,
    lineHeight: 15,
    color: '#6B7280',
    fontFamily: FONT,
  },

  input: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    fontSize: 14,
    fontFamily: FONT,
    color: '#111827',
    backgroundColor: '#FFFFFF',
  },

  focusedInput: {
    borderColor: PINK,
    borderWidth: 1.5,
  },

  // Password-field row — wraps the TextInput + eye toggle in a single
  // bordered pill so the contour reads as one input and the eye sits
  // on the right edge without overlapping the user's typing.
  passwordWrap: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    paddingHorizontal: 13,
    fontSize: 14,
    fontFamily: FONT,
    color: '#111827',
    // RN-web only — kills the default focus ring so it doesn't double
    // with the parent pill's focused border.
    outlineStyle: 'none' as any,
  },
  passwordEye: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  dobInputBox: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },

  dobInput: {
    flex: 1,
    height: '100%',
    fontSize: 14,
    fontFamily: FONT,
    color: '#111827',
  },

  miniCalendar: {
    marginTop: 8,
    width: '100%',
    maxWidth: 320,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 12,
    padding: 10,
    backgroundColor: '#FFFFFF',
  },

  calendarTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },

  monthsRow: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },

  smallMonth: {
    width: 38,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    alignItems: 'center',
    justifyContent: 'center',
  },

  activeSmallMonth: {
    backgroundColor: PINK,
    borderColor: PINK,
  },

  smallMonthText: {
    fontSize: 10,
    fontFamily: FONT,
    color: '#111827',
  },

  activeSmallMonthText: {
    color: '#FFFFFF',
  },

  smallYearInput: {
    width: 58,
    height: 30,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 12,
    fontFamily: FONT,
    color: '#111827',
  },

  smallDaysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },

  smallDay: {
    width: '14.28%',
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },

  smallDayText: {
    fontSize: 11,
    fontFamily: FONT,
    color: '#111827',
  },

  selectInput: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
  },

  selectPlaceholder: {
    fontSize: 14,
    fontFamily: FONT,
    color: '#A0A4B0',
  },

  uploadBox: {
    minHeight: 78,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 14,
    paddingHorizontal: 14,
  },

  largeUploadBox: { minHeight: 150 },

  uploadIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#FFF0F6',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 8,
  },

  uploadTitle: { fontSize: 13, fontFamily: FONT, color: '#111827', textAlign: 'center' },
  uploadSubtitle: { marginTop: 4, fontSize: 11, fontFamily: FONT, color: '#8A8A9E', textAlign: 'center' },

  bioBox: { width: '100%' },

  bioInput: {
    height: 100,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingTop: 12,
    fontSize: 14,
    fontFamily: FONT,
    color: '#111827',
    backgroundColor: '#FFFFFF',
  },

  signUpButton: {
    marginTop: 10,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // textAlign: 'center' + flexShrink:1 keeps long labels clean and
  // single-line in the pill no matter how narrow the row is.
  signUpText: {
    fontSize: 14,
    fontFamily: FONT,
    color: '#FFFFFF',
    textAlign: 'center',
    flexShrink: 1,
  },

  loginText: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 13,
    fontFamily: FONT,
    color: '#8A8A9E',
  },

  loginLink: {
    color: PINK,
  },

  pressedButton: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },

  pressedSmall: {
    transform: [{ scale: 0.96 }],
    opacity: 0.85,
  },

  selectValue: { fontSize: 14, fontFamily: FONT, color: '#111827' },
  dropdownList: {
    marginTop: 4, borderWidth: 1, borderColor: '#E1E4EA',
    borderRadius: 10, backgroundColor: '#FFFFFF', overflow: 'hidden',
  },
  dropdownItem: {
    paddingHorizontal: 13, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
  },
  dropdownText: { fontSize: 13, fontFamily: FONT, color: '#111827' },
  dropdownSelected: { color: '#FF0062' },
});