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
import BusinessLocationMap from '../../components/BusinessLocationMap';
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
  checkAddressLine,
  checkBusinessName,
  checkEmail,
  checkName,
  checkOptionalUrl,
  checkPassword,
  checkPostalCode,
  checkYear,
  firstError,
} from '../../lib/validation';
import { apiFetch, WEB_BASE_URL } from '../../lib/api';
import { useEmailTaken } from '../../lib/useEmailTaken';

const isWeb = Platform.OS === 'web';
const FONT = 'NexaXBold';
const PINK = '#FF0062';

export default function RegisterBusinessScreen() {
  const [descriptionFocused, setDescriptionFocused] = useState(false);

  const [form, setForm] = useState({
    email: '',
    password: '',
    businessName: '',
    contactPerson: '',
    phone: '',          // local digits only
    callingCode: '',    // e.g. "39" — auto-filled from country
    countryCode: '',    // e.g. "IT" — used by city scope + phone validation
    city: '',
    country: '',
    address: '',
    postalCode: '',

    businessLogo: '',
    description: '',
    industry: '',
    websiteUrl: '',
    contactEmail: '',
    taxId: '',
    companySize: '',
    foundedYear: '',
    latitude: '',
    longitude: '',
  });

  const [pendingFiles, setPendingFiles] = useState<Record<string, PendingFile>>({});
  const setFile = (file: PendingFile) =>
    setPendingFiles(prev => ({ ...prev, [file.field]: file }));

  const handleChange = (key: string, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
  };

  const buildEmailRedirect = () => {
    if (Platform.OS !== 'web') return 'skillbridge://auth/callback';
    // Single-source-of-truth fallback — see payment.tsx for the reasoning.
    if (typeof window === 'undefined') return `${WEB_BASE_URL}/auth/callback`;
    return window.location.origin + '/auth/callback';
  };

  const showMessage = (msg: string) => {
    void prettyAlert({ title: 'Please review this step', message: msg, kind: 'warning' });
  };

  // Multi-step state — same pattern as register-student. One route, four
  // logical pages with a progress bar + Next/Back at the bottom.
  const [step, setStep] = useState(0);

  // Inline email check — debounced, fires as the user types. Backend
  // does ONE round-trip via a native CASE+EXISTS query so the result
  // lands within ~debounce + 100 ms.
  const { taken: emailTaken, available: emailAvailable, checking: checkingEmail } = useEmailTaken(form.email);
  // Order: Account → About → Location → Contact. Location is BEFORE
  // Contact because the phone field on the Contact step depends on
  // the country picked on the Location step (so the +CC prefix is
  // auto-filled and the per-country phone validator has a country to
  // validate against).
  const STEP_TITLES = [
    'Account',
    'About the business',
    'Location',
    'Contact',
  ];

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
        checkBusinessName(form.businessName),
        // Contact person uses the personal-name validator (single first
        // name only — full names with spaces are rejected).
        form.contactPerson
          ? checkName(form.contactPerson, 'Contact person')
          : null,
        checkYear(form.foundedYear, 'Founded year', 1800),
      ]);
    }
    // Step 2 = Location (moved before Contact so phone has country context)
    if (s === 2) {
      return firstError([
        form.country ? null : 'Please pick your country from the list.',
        checkAddressLine(form.city, 'City'),
        checkAddressLine(form.address, 'Address'),
        checkPostalCode(form.postalCode, form.country),
      ]);
    }
    // Step 3 = Contact (phone now has the +CC prefix from step 2)
    if (s === 3) {
      return firstError([
        checkOptionalUrl(form.websiteUrl, 'Website URL'),
        form.contactEmail ? checkEmail(form.contactEmail) : null,
        validatePhoneForCountry(
          form.phone,
          form.callingCode,
          form.countryCode,
          true,
        ),
      ]);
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

  const handleSignUp = async () => {
    const err = firstError([
      checkEmail(form.email),
      checkPassword(form.password),
      checkBusinessName(form.businessName),
      // Contact person uses the personal-name validator (single first name —
      // full names with spaces are rejected, matching the project spec).
      form.contactPerson ? checkName(form.contactPerson, 'Contact person') : null,
      validatePhoneForCountry(form.phone, form.callingCode, form.countryCode, true),
      checkOptionalUrl(form.websiteUrl, 'Website URL'),
      form.contactEmail ? checkEmail(form.contactEmail) : null,
      checkAddressLine(form.city, 'City'),
      form.country ? null : 'Please pick your country from the list.',
      checkAddressLine(form.address, 'Address'),
      checkPostalCode(form.postalCode, form.country),
      checkYear(form.foundedYear, 'Founded year', 1800),
    ]);
    if (err) {
      showMessage(err);
      return;
    }
    try {
      const registration = {
        email: form.email,
        authProvider: 'email',
        businessName: form.businessName.trim(),
        contactPersonName: form.contactPerson ? form.contactPerson.trim() : null,
        phone: combinePhone(form.callingCode, form.phone),
        businessAddress: form.address,
        businessCity: form.city,
        businessCountry: form.country,
        postalCode: form.postalCode,
        description: form.description || null,
        industry: form.industry || null,
        websiteUrl: form.websiteUrl || null,
        contactEmail: form.contactEmail || null,
        taxId: form.taxId || null,
        companySize: form.companySize || null,
        foundedYear: form.foundedYear ? Number(form.foundedYear) : null,
        latitude: form.latitude ? Number(form.latitude) : null,
        longitude: form.longitude ? Number(form.longitude) : null,
      };

      // AsyncStorage holds ONLY the email + file metadata — never the
      // base64 file body. Browsers cap localStorage at ~5 MB, so a
      // single logo PNG can blow that limit and the user sees the
      // dreaded "The quota has been exceeded" popup. The base64 bodies
      // live in component state for the upload step that follows
      // payment.
      try {
        await AsyncStorage.setItem('pendingRegistration', JSON.stringify({
          userType: 'business',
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

      // Pay-first signup — backend stores the form in pending_signups and
      // emails the confirmation link. NOTHING is created in Supabase
      // auth.users yet.
      await apiFetch('/api/signup/start', {
        method: 'POST',
        body: JSON.stringify({
          email: form.email,
          password: form.password,
          userType: 'business',
          registration,
        }),
      });

      router.push('/email/check-email');
    } catch (err: any) {
      await AsyncStorage.removeItem('pendingRegistration').catch(() => {});
      const raw = String(err?.message ?? '');
      const isQuota = /quota|QuotaExceeded|storage/i.test(raw);
      showMessage(
        isQuota
          ? 'Something went wrong sending your registration. Please try again.'
          : raw || 'Something went wrong.',
      );
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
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
                <Ionicons name="briefcase-outline" size={13} color={PINK} />
                <Text style={styles.headerChipText}>
                  Business sign-up · Step {step + 1} of {STEP_TITLES.length}
                </Text>
              </View>
              <Text style={styles.title}>{STEP_TITLES[step]}</Text>
              <Text style={styles.titleSubtitle}>
                {step === 0
                  ? 'Pick the email and password you\'ll sign in with.'
                  : step === 1
                  ? 'Tell us about your company.'
                  : step === 2
                  ? 'Where the business operates from — drop a pin on the map.'
                  : 'How students and other users can reach you.'}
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
                  onChangeText={(t: string) => handleChange('email', t)}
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
                  onChangeText={(t: string) => handleChange('password', t)}
                />
              </Section>
              ) : null}

              {/* ── 2. Business profile ── */}
              {step === 1 ? (
              <Section icon="business-outline" title="About the business">
                <Field
                  label="Business Name"
                  required
                  placeholder="e.g. SkillBridge sh.p.k."
                  value={form.businessName}
                  onChangeText={(t: string) => handleChange('businessName', t)}
                />

                <Field
                  label="Contact Person"
                  hint="First name only."
                  placeholder="e.g. Viola"
                  value={form.contactPerson}
                  onChangeText={(t: string) => handleChange('contactPerson', t)}
                />

                <FilePicker
                  label="Business Logo (optional)"
                  bucket="logos"
                  field="logoUrl"
                  accept="image/*"
                  icon="business-outline"
                  onSelected={setFile}
                />

                <View style={styles.field}>
                  <Text style={styles.label}>Description</Text>

                  <TextInput
                    style={[
                      styles.textarea,
                      descriptionFocused && {
                        borderColor: PINK,
                        borderWidth: 2,
                      },
                    ]}
                    placeholder="Write a short business description..."
                    placeholderTextColor="#A0A4B0"
                    multiline
                    textAlignVertical="top"
                    value={form.description}
                    onChangeText={(t: string) => handleChange('description', t)}
                    onFocus={() => setDescriptionFocused(true)}
                    onBlur={() => setDescriptionFocused(false)}
                  />
                </View>

                <Field
                  label="Industry"
                  placeholder="Example: Technology, Education, Food..."
                  value={form.industry}
                  onChangeText={(t: string) => handleChange('industry', t)}
                />

                <SelectField
                  label="Company Size"
                  placeholder="Select company size"
                  /* Values must match the backend CompanySize enum exactly. */
                  options={[
                    { value: 'SIZE_1_10', label: '1 – 10' },
                    { value: 'SIZE_11_50', label: '11 – 50' },
                    { value: 'SIZE_51_200', label: '51 – 200' },
                    { value: 'SIZE_201_500', label: '201 – 500' },
                    { value: 'SIZE_500_PLUS', label: '500+' },
                  ]}
                  value={form.companySize}
                  onSelect={(v: string) => handleChange('companySize', v)}
                />

                <Field
                  label="Founded Year"
                  placeholder="Example: 2020"
                  value={form.foundedYear}
                  onChangeText={(t: string) => handleChange('foundedYear', t)}
                />

                <Field
                  label="Tax ID"
                  placeholder="Enter tax ID"
                  value={form.taxId}
                  onChangeText={(t: string) => handleChange('taxId', t)}
                />
              </Section>
              ) : null}

              {/* ── 3. Location & map (now BEFORE Contact so the
                  Country pick on this step pre-fills the +CC prefix
                  used by the Phone field on the next step). ── */}
              {step === 2 ? (
              <Section icon="location-outline" title="Location">
                {/* labelStyle / hintStyle so Country / City titles use
                    the same NexaXBold font as every other field on
                    this page (Address, Postal Code, Phone, etc.). */}
                <CountryField
                  label="Country"
                  required
                  hint="Pick the country your business operates from. Sets your phone prefix and scopes city suggestions."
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
                  placeholder="Street, building, floor…"
                  value={form.address}
                  onChangeText={(t: string) => handleChange('address', t)}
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
                  onChangeText={(t: string) => handleChange('postalCode', t)}
                />

                <View style={styles.mapSection}>
                  <Text style={styles.label}>Exact business location</Text>

                  <View style={styles.mapLayout}>
                    <View style={styles.mapBox}>
                      <BusinessLocationMap
                        latitude={form.latitude}
                        longitude={form.longitude}
                        onLocationChange={(lat: string, lng: string) => {
                          handleChange('latitude', lat);
                          handleChange('longitude', lng);
                        }}
                      />
                    </View>

                    <View style={styles.coordinatesBox}>
                      <Field
                        label="Latitude"
                        placeholder="Example: 41.3275"
                        value={form.latitude}
                        onChangeText={(t: string) => handleChange('latitude', t)}
                      />

                      <Field
                        label="Longitude"
                        placeholder="Example: 19.8189"
                        value={form.longitude}
                        onChangeText={(t: string) => handleChange('longitude', t)}
                      />
                    </View>
                  </View>

                  <Text style={styles.mapHint}>
                    Drop a pin on the map or type the coordinates manually.
                    These values will be saved to your business profile.
                  </Text>
                </View>
              </Section>
              ) : null}

              {/* ── 4. Contact & links (LAST so the phone field already
                  has the +CC prefix from the Location step's country
                  picker). ── */}
              {step === 3 ? (
              <Section icon="call-outline" title="Contact">
                <Field
                  label="Website URL"
                  placeholder="https://example.com"
                  value={form.websiteUrl}
                  onChangeText={(t: string) => handleChange('websiteUrl', t)}
                />

                <Field
                  label="Contact Email"
                  placeholder="business@example.com"
                  value={form.contactEmail}
                  onChangeText={(t: string) => handleChange('contactEmail', t)}
                />

                <PhoneField
                  label="Phone"
                  hint="Country code is filled from the country you picked on the previous step. Just type your local number — we'll validate it for that country."
                  countryCode={form.countryCode}
                  callingCode={form.callingCode}
                  value={form.phone}
                  onChange={(digits) => handleChange('phone', digits)}
                  labelStyle={styles.label}
                  hintStyle={styles.hint}
                />
              </Section>
              ) : null}

              {/* Step nav — Back + Next on intermediate steps,
                  Back + Create account on the last step. */}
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
                    <Text style={styles.signUpText}>Create my business account</Text>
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
}: any) {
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
        {required && <Text style={styles.star}> *</Text>}
      </Text>

      {!!hint && <Text style={styles.hint}>{hint}</Text>}

      {secure ? (
        <View
          style={[
            styles.passwordWrap,
            focused && { borderColor: PINK, borderWidth: 2 },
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
            focused && { borderColor: PINK, borderWidth: 2 },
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

type SelectOption = { value: string; label: string };
function SelectField({
  label, placeholder, options = [], value, onSelect,
}: {
  label: string; placeholder: string;
  options?: SelectOption[]; value?: string; onSelect?: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find(o => o.value === value);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable style={styles.selectInput} onPress={() => setOpen(o => !o)}>
        <Text style={selected ? { fontSize: 14, fontFamily: FONT, color: '#111827' } : styles.selectPlaceholder}>
          {selected?.label ?? placeholder}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#A0A4B0" />
      </Pressable>
      {open ? (
        <View style={{ marginTop: 4, borderWidth: 1, borderColor: '#E1E4EA', borderRadius: 10, backgroundColor: '#FFF', overflow: 'hidden' }}>
          {options.map(opt => (
            <Pressable
              key={opt.value}
              onPress={() => { onSelect?.(opt.value); setOpen(false); }}
              style={{ paddingHorizontal: 13, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' }}
            >
              <Text style={{ fontSize: 13, fontFamily: FONT, color: value === opt.value ? PINK : '#111827' }}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  scrollContent: { flexGrow: 1, paddingBottom: 60 },

  page: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 70,
    backgroundColor: '#FFF7FB',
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

  /* Step nav (Back + Next/Submit). On WEB the two buttons sit side-by-side
   * sharing the row width; on MOBILE the Create-account button label
   * ("Create my business account") is too long to fit in a 50%-width
   * fixed-height pill — it wrapped to two lines and got clipped inside
   * the height: 46. Stacking vertically on mobile gives each button the
   * full row width so the label fits comfortably on a single line. */
  stepNavRow: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 10,
    marginTop: 4,
  },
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

  content: {
    maxWidth: isWeb ? 920 : 560,
    alignSelf: 'center',
    width: '100%',
  },

  // The form-sheet wraps the whole step content in one big white card.
  // Pink border + pink shadow tie it to the rest of the app.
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
    color: PINK,
    fontFamily: FONT,
    fontSize: 13,
  },

  form: { gap: 14 },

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
    backgroundColor: '#FFF',
  },

  // Password-field row — wraps the TextInput + eye toggle in a single
  // bordered pill so the contour reads as one input and the eye sits
  // on the right edge without overlapping the user's typing.
  passwordWrap: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    backgroundColor: '#FFF',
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

  textarea: {
    height: 100,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingTop: 12,
    fontSize: 14,
    fontFamily: FONT,
    color: '#111827',
    backgroundColor: '#FFF',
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
    backgroundColor: '#FFF',
  },

  selectPlaceholder: { fontSize: 14, fontFamily: FONT, color: '#A0A4B0' },

  uploadBox: {
    minHeight: 78,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: '#FFF',
  },

  uploadIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#FFF0F6',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 8,
  },

  uploadTitle: { fontSize: 13, fontFamily: FONT, color: '#111827' },
  uploadSubtitle: { marginTop: 4, fontSize: 11, fontFamily: FONT, color: '#8A8A9E' },

  mapSection: { marginTop: 8 },

  mapLayout: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: 16,
  },

  mapBox: {
    flex: 2,
    height: 240,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#F7F7FA',
  },

  coordinatesBox: { flex: 1, gap: 14 },

  mobileMapPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },

  mapPlaceholderText: {
    marginTop: 10, textAlign: 'center', fontFamily: FONT, color: '#8A8A9E', fontSize: 12,
  },

  mapHint: { marginTop: 8, fontSize: 11, fontFamily: FONT, color: '#8A8A9E' },

  signUpButton: {
    marginTop: 16,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // textAlign: 'center' so any wrapping renders cleanly. flexShrink
  // lets the label compress if the row is tight. Keeping the font size
  // sane (13/14) so "Create my business account" fits cleanly in the
  // pill at any width.
  signUpText: {
    color: '#FFF',
    fontSize: 14,
    fontFamily: FONT,
    textAlign: 'center',
    flexShrink: 1,
  },

  loginText: { textAlign: 'center', marginTop: 10, fontFamily: FONT, color: '#8A8A9E', fontSize: 13 },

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