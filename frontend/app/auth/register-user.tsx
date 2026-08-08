import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { prettyAlert } from '@/components/PrettyAlert';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
  checkWorkExperience,
  firstError,
} from '../../lib/validation';
import { apiFetch, WEB_BASE_URL } from '../../lib/api';
import { useEmailTaken } from '../../lib/useEmailTaken';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function RegisterUserScreen() {
  const [form, setForm] = useState({
    email: '',
    password: '',
    firstName: '',
    lastName: '',
    occupation: '',
    phone: '',          // local digits only
    callingCode: '',    // e.g. "39" — auto-filled from country
    countryCode: '',    // e.g. "IT" — used by city scope + phone validation
    dateOfBirth: '',
    gender: '',
    city: '',
    country: '',
    address: '',
    postalCode: '',
    bio: '',
    workExperience: '',
  });

  const [bioFocused, setBioFocused] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<Record<string, PendingFile>>({});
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

  const buildEmailRedirect = () => {
    if (Platform.OS !== 'web') return 'skillbridge://auth/callback';
    // Same single-source-of-truth fallback as payment.tsx — reads from
    // lib/api.ts (DEV_IP or EXPO_PUBLIC_WEB_URL) so the IP only lives in
    // one place when it rotates day-to-day.
    if (typeof window === 'undefined') return `${WEB_BASE_URL}/auth/callback`;
    return window.location.origin + '/auth/callback';
  };

  const showMessage = (message: string) => {
    void prettyAlert({ title: 'Please review this step', message, kind: 'warning' });
  };

  // Multi-step state — same pattern as register-student / register-business.
  const [step, setStep] = useState(0);
  // `submitting` flips true the instant the user hits "Create my
  // account" on the last step and only flips back if the network call
  // errors (on success the user is navigated to /email/check-email
  // before this component unmounts). Drives two pieces of UI:
  //   1. an inline spinner + "Creating account…" label on the
  //      primary CTA so the button itself shows it heard the tap;
  //   2. a full-screen modal overlay (rendered at the bottom of the
  //      JSX) so the user can't navigate away, can't tap anything
  //      else, and gets a clear "Hang tight — we're creating your
  //      account" message. Sign-up takes several seconds because the
  //      backend uploads files + sends the confirmation email
  //      synchronously inside /api/signup/start, and without this
  //      overlay the screen sat completely silent the whole time.
  const [submitting, setSubmitting] = useState(false);
  const STEP_TITLES = [
    'Account',
    'About you',
    'Where you live',
    'Work',
  ];

  // Inline email check — debounced, fires as the user types. Backend
  // does ONE round-trip via a native CASE+EXISTS query so the result
  // lands within ~debounce + 100 ms.
  const { taken: emailTaken, available: emailAvailable, checking: checkingEmail } = useEmailTaken(form.email);

  const validateStep = (s: number): string | null => {
    if (s === 0) {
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
        // `false` (not optional) — DOB is required AND must pass the
        // 18+ rule. Matches the student form's behaviour: empty DOB
        // fails the step, under-18 DOB fails the step, anything ≥ 18
        // passes. The * marker on the DateOfBirthField label below
        // signals this to the user up front.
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
      return firstError([
        checkAddressLine(form.occupation, 'Occupation'),
      ]);
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) { showMessage(err); return; }
    if (step < STEP_TITLES.length - 1) {
      setStep(step + 1);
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
    const err = firstError([
      checkEmail(form.email),
      checkPassword(form.password),
      checkName(form.firstName, 'First name'),
      checkName(form.lastName, 'Last name'),
      checkAddressLine(form.occupation, 'Occupation'),
      validatePhoneForCountry(form.phone, form.callingCode, form.countryCode, true),
      // Belt-and-braces — final submit re-checks DOB as required so the
      // user can't bypass the step-1 gate by navigating back/forward.
      checkDateOfBirth(form.dateOfBirth, false),
      checkAddressLine(form.city, 'City'),
      form.country ? null : 'Please pick your country from the list.',
      checkAddressLine(form.address, 'Address'),
      checkPostalCode(form.postalCode, form.country),
      checkWorkExperience(form.workExperience),
    ]);
    if (err) {
      showMessage(err);
      return;
    }
    setSubmitting(true);
    try {
      const registration = {
        email: form.email,
        authProvider: 'email',
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: combinePhone(form.callingCode, form.phone),
        dateOfBirth: toISODate(form.dateOfBirth),
        city: form.city,
        country: form.country,
        address: form.address,
        postalCode: form.postalCode,
        bio: form.bio || null,
        occupation: form.occupation,
        workExperienceYears: form.workExperience ? Number(form.workExperience) : null,
        cvUrl: null,
      };

      // AsyncStorage holds ONLY the email + file metadata — never the
      // base64 file body. See the matching change in register-student /
      // register-business for the full reasoning. This is the fix for
      // the "The quota has been exceeded" popup on web.
      try {
        await AsyncStorage.setItem('pendingRegistration', JSON.stringify({
          userType: 'other_user',
          email: form.email,
          pendingFileMeta: Object.values(pendingFiles).map((f) => ({
            bucket: f.bucket,
            field: f.field,
            name: f.name,
            mimeType: f.mimeType,
          })),
        }));
      } catch (storageError: any) {
        console.warn('pendingRegistration storage skipped:', storageError?.message);
      }

      // Pay-first signup — backend stores the form in pending_signups,
      // and (because we ship the picked files inline in this same POST)
      // also uploads any base64 file bodies to Supabase Storage and
      // patches the resulting URLs into registration_json IN THE SAME
      // TRANSACTION. Mirrors register-student's flow — previously this
      // page only sent the form data, so any CV the user attached was
      // silently dropped and the profile later showed "Not provided".
      // The base64 bodies live in component state only (never in
      // AsyncStorage) so we don't hit the browser localStorage quota.
      const pendingFilesPayload = Object.values(pendingFiles).map((f) => ({
        bucket: f.bucket,
        field: f.field,
        name: f.name,
        mimeType: f.mimeType,
        base64: f.base64,
      }));
      // Loud breadcrumb in the browser console so if a file misses we
      // can spot whether the frontend actually sent it. Open DevTools
      // → Console before submitting and watch for these lines.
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
          userType: 'other_user',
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

      // Cross-check: every file we sent should come back in
      // uploadedFiles. If anything's missing — body truncation, base64
      // rejected, Supabase Storage hiccup — surface it before pushing
      // the user to /email/check-email so they aren't blindsided by a
      // "Not provided" on their profile later.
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
          field === 'cvUrl'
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
            'Your signup was saved, but one or more documents didn\'t reach our servers and will show as "Not provided" on your profile:\n\n' +
            list +
            '\n\nYou can re-upload them from Edit Profile once you finish signing in. If this keeps happening, check the file size (max 50 MB) and try a different file.',
          kind: 'warning',
        });
      }

      // The backend returns { ok, email, token, emailSent, message, emailError? }.
      // If SMTP failed (Gmail rate-limited, bad app password, recipient
      // domain rejected, etc.) we DON'T want to silently navigate to
      // "Check your inbox" — surface a friendly warning so they know to
      // use the Resend link.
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
      // No setSubmitting(false) on success — we're navigating away,
      // and clearing the flag now would briefly flash the un-busy
      // button + un-overlay between the alert dismissal and the
      // route transition.
    } catch (err: any) {
      await AsyncStorage.removeItem('pendingRegistration').catch(() => {});
      const raw = String(err?.message ?? '');
      const isQuota = /quota|QuotaExceeded|storage/i.test(raw);
      showMessage(
        isQuota
          ? 'Something went wrong sending your registration. Please try again.'
          : raw || 'Something went wrong.',
      );
      // Failure path: drop back into "you can edit + retry" mode so
      // the user isn't trapped behind a frozen overlay.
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
            <View style={styles.headerStrip}>
              <View style={styles.headerChip}>
                <Ionicons name="person-outline" size={13} color={PINK} />
                <Text style={styles.headerChipText}>
                  Other user sign-up · Step {step + 1} of {STEP_TITLES.length}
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
                  : 'Your work background so businesses know what you do.'}
              </Text>
              <Text style={styles.requiredText}>* Required field</Text>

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
              {/* ── 1. Account ── */}
              {step === 0 ? (
              <Section icon="key-outline" title="Account">
                <Field
                  label="Email"
                  required
                  placeholder="any.email@any-domain.com / .edu.al / .co.uk ..."
                  value={form.email}
                  onChangeText={(text: string) => handleChange('email', text)}
                />
                {/* Inline availability status — three states:
                    taken → red box; available → green box; checking → grey hint. */}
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
                    style={[
                      styles.bioInput,
                      bioFocused && { borderColor: PINK, borderWidth: 2 },
                    ]}
                    placeholder="Tell us about yourself..."
                    placeholderTextColor="#A0A4B0"
                    multiline
                    textAlignVertical="top"
                    value={form.bio}
                    onChangeText={(text: string) => handleChange('bio', text)}
                    onFocus={() => setBioFocused(true)}
                    onBlur={() => setBioFocused(false)}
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

              {/* ── 3. Location & phone ── */}
              {step === 2 ? (
              <Section icon="location-outline" title="Where you live">
                {/* labelStyle / hintStyle so Country / City titles use
                    the same NexaXBold font as every other field on
                    this page (Address, Postal Code, Phone, etc.). */}
                <CountryField
                  label="Country"
                  required
                  hint="Pick your country from the list. Sets your phone prefix and scopes city suggestions."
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
                  placeholder="e.g. 1001"
                  value={form.postalCode}
                  onChangeText={(text: string) =>
                    handleChange('postalCode', text)
                  }
                />

                <PhoneField
                  label="Phone"
                  hint="Country code is filled in from the country you picked above. Type your local number — we'll validate it for that country."
                  countryCode={form.countryCode}
                  callingCode={form.callingCode}
                  value={form.phone}
                  onChange={(digits) => handleChange('phone', digits)}
                  /* Match the NexaXBold label + hint typography used by
                     every other field on this form. Without these the
                     Phone field's internal styles fall back to the
                     system sans-serif and look out of family. */
                  labelStyle={styles.label}
                  hintStyle={styles.hint}
                />
              </Section>
              ) : null}

              {/* ── 4. Work ── */}
              {step === 3 ? (
              <Section icon="briefcase-outline" title="Work">
                <Field
                  label="Occupation"
                  required
                  placeholder="Enter your occupation"
                  value={form.occupation}
                  onChangeText={(text: string) =>
                    handleChange('occupation', text)
                  }
                />

                <Field
                  label="Work Experience"
                  placeholder="Enter your work experience"
                  value={form.workExperience}
                  onChangeText={(text: string) =>
                    handleChange('workExperience', text)
                  }
                />

                <FilePicker
                  label="CV (optional)"
                  bucket="cvs"
                  field="cvUrl"
                  /* PDF or Word doc — both are accepted */
                  accept="application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
                  icon="document-attach-outline"
                  onSelected={setFile}
                />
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
                      pressed && styles.pressedButton,
                    ]}
                    onPress={handleSignUp}
                  >
                    <Text style={styles.signUpText}>Create my account</Text>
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

      {/* Submitting overlay — full-screen, non-dismissable while the
          /api/signup/start round-trip is in flight. The request can
          take several seconds (it uploads attached files to Supabase
          Storage AND fires off the confirmation email synchronously),
          so without this card the page sat completely silent and the
          user thought the tap was lost. The modal blocks any further
          interaction so a frantic second tap can't fire a duplicate
          request, and it auto-dismisses when we navigate to
          /email/check-email (component unmounts). */}
      <Modal
        visible={submitting}
        transparent
        animationType="fade"
        onRequestClose={() => { /* block hardware back */ }}
      >
        <View style={styles.submittingOverlay}>
          <View style={styles.submittingCard}>
            <ActivityIndicator size="large" color="#FF0062" />
            <Text style={styles.submittingTitle}>Creating your account…</Text>
            <Text style={styles.submittingBody}>
              Hang tight — we're saving your details and sending the
              confirmation email. This usually takes a few seconds.
              Please don't close this tab.
            </Text>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function RequiredStar() {
  return <Text style={styles.star}> *</Text>;
}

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
  hint?: string;
}) {
  const [focused, setFocused] = useState(false);
  // Password reveal toggle — eye icon flips the field between hidden
  // bullets and plain text. Same pattern used on the other register-*
  // screens.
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
        <View
          style={[
            styles.passwordWrap,
            focused ? { borderColor: PINK, borderWidth: 2 } : {},
          ]}
        >
          <TextInput
            style={styles.passwordInput}
            placeholder={placeholder}
            placeholderTextColor="#A0A4B0"
            secureTextEntry={showAsPassword}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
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
              color={PINK}
            />
          </Pressable>
        </View>
      ) : (
        <TextInput
          style={[
            styles.input,
            focused ? { borderColor: PINK, borderWidth: 2 } : {},
          ]}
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
  label,
  required,
  placeholder,
  options = [],
  value,
  onSelect,
  hint,
}: {
  label: string;
  required?: boolean;
  placeholder: string;
  options?: string[];
  value?: string;
  onSelect?: (val: string) => void;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required && <RequiredStar />}
      </Text>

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
            <Pressable
              key={opt}
              style={styles.dropdownItem}
              onPress={() => { onSelect?.(opt); setOpen(false); }}
            >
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
  // ── "Creating account…" overlay ────────────────────────────────
  submittingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  submittingCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingVertical: 28,
    paddingHorizontal: 22,
    alignItems: 'center',
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 24,
    elevation: 8,
  },
  submittingTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'center',
  },
  submittingBody: {
    fontSize: 13.5,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 19,
    fontWeight: '600',
  },
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  scroll: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  scrollContent: { flexGrow: 1, paddingBottom: 60 },

  page: {
    flex: 1,
    width: '100%',
    backgroundColor: '#FFF7FB',
    paddingHorizontal: 22,
    paddingTop: 70,
    paddingBottom: 40,
  },

  /* ── New section-card layout ── */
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

  /* Progress bar — one segment per step. */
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
  stepBarSegmentDone: { backgroundColor: PINK },
  stepBarLabel: {
    fontSize: 10,
    color: '#9CA3AF',
    fontWeight: '700',
    fontFamily: FONT,
    textAlign: 'center',
  },
  stepBarLabelActive: { color: PINK, fontWeight: '900' },

  /* Step nav (Back + Next/Submit). On WEB Back + Submit share the row;
   * on MOBILE they stack so the long Submit label ("Create my account")
   * fits without clipping inside a fixed-height pill — same fix applied
   * to all three register-* screens. */
  stepNavRow: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 10,
    marginTop: 4,
  },
  // Pink hint banner under the CV picker — same family as the student
  // register page so both signup flows read the same.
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

  content: { width: '100%', maxWidth: isWeb ? 920 : 560, alignSelf: 'center' },

  // The form-sheet wraps the whole step content in one big white card
  // with pink border + pink shadow.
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

  form: { width: '100%', gap: 14 },

  // Inline duplicate-email warning beneath the email field.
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
  // Green confirmation pill — soft success palette.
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

  row: { flexDirection: 'row', gap: 10 },

  field: { width: '100%' },
  halfField: { flex: 1 },

  label: {
    marginBottom: 6,
    fontSize: 13,
    fontFamily: FONT,
    // Explicit bold so labels render consistently even when the custom
    // font fails to load and we fall back to the system font.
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

  selectValue: {
    flex: 1,
    fontSize: 14,
    fontFamily: FONT,
    color: '#111827',
  },
  dropdownList: {
    marginTop: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    overflow: 'hidden',
  },
  dropdownItem: {
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  dropdownText: {
    fontSize: 14,
    fontFamily: FONT,
    color: '#374151',
  },
  dropdownSelected: {
    color: PINK,
    fontWeight: '700',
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

  // Password-field row — wraps the TextInput + eye toggle in a single
  // bordered pill so the contour reads as one input.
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

  selectPlaceholder: { fontSize: 14, fontFamily: FONT, color: '#A0A4B0' },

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

  uploadBox: {
    minHeight: 78,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  largeUploadBox: { minHeight: 130 },

  uploadIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },

  uploadTitle: {
    fontSize: 13,
    fontFamily: FONT,
    color: '#111827',
    textAlign: 'center',
  },

  uploadSubtitle: {
    marginTop: 4,
    fontSize: 11,
    fontFamily: FONT,
    color: '#8A8A9E',
    textAlign: 'center',
  },

  signUpButton: {
    marginTop: 14,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // textAlign:'center' + flexShrink keeps long labels clean even when
  // the row shares width with a sibling button.
  signUpText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FONT,
    textAlign: 'center',
    flexShrink: 1,
  },

  loginText: {
    marginTop: 10,
    textAlign: 'center',
    fontFamily: FONT,
    fontSize: 13,
    color: '#8A8A9E',
  },

  loginLink: {
    color: PINK,
  },

  pressedButton: {
    transform: [{ scale: 0.98 }],
  },

  pressedSmall: {
    transform: [{ scale: 0.96 }],
  },
});