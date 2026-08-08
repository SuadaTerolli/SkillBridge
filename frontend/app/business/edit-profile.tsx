import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert as RNAlert,
    Image,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from 'react-native';
import BusinessLocationMap from '../../components/BusinessLocationMap';
import CityField from '../../components/CityField';
import CountryField from '../../components/CountryField';
import PhoneField from '../../components/PhoneField';
import { prettyAlert, type PrettyAlertKind } from '../../components/PrettyAlert';
import { COUNTRIES } from '../../lib/countries';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { signOutAndGo, supabase } from '@/lib/supabase';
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
} from '@/lib/validation';
import { validatePhoneForCountry } from '../../components/PhoneField';

/**
 * Local `Alert.alert(...)` shim that redirects every single-message
 * popup on this page to the branded pink `prettyAlert` modal. The
 * tone (success / error / warning / info) is inferred from the
 * title so existing call-sites don't need to be rewritten one by
 * one — anything like "Success", "Saved", "Updated" lands as a
 * green pink check; anything like "Error", "Failed", "Could not"
 * lands as a red icon; anything like "Missing", "Bad", "Please"
 * lands as a warning. Multi-button confirm dialogs (Alert.alert
 * with an array of buttons) still fall through to the real
 * RN Alert so cancel-style behaviour keeps working.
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
    // Preserve confirm-style behaviour (Cancel + OK buttons).
    if (Array.isArray(buttons) && buttons.length > 0) {
      RNAlert.alert(title, message, buttons);
      return;
    }
    void prettyAlert({ title, message, kind: inferKind(title) });
  },
};

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const companySizes = ['1-10', '11-50', '51-200', '201-500', '500+'];

type Subscription = {
  planType: string;
  amount: number;
  currency: string;
  status: string;
  paymentProvider: string;
  currentPeriodEnd: string;
  /** Backend flips this to true when the user clicks Cancel. They retain
   *  access until currentPeriodEnd, so we keep showing the subscription
   *  block but append a "cancelled — renew by …" caption. */
  cancelAtPeriodEnd?: boolean;
};

export default function BusinessEditProfileScreen() {
  // Window width for explicit-pixel city-field sizing. On iOS the
  // CityField's TextInput stubbornly resizes to its content width
  // even with `width: '100%'`, so we hand it a real pixel measurement
  // derived from the viewport minus the page+section padding.
  const { width: windowWidth } = useWindowDimensions();
  // Page paddingHorizontal: 14 (mobile) + section paddingHorizontal: 14
  // = 28 each side → 56 lost. Subtract a touch more for safety.
  const cityFieldWidth = isWeb ? undefined : Math.max(0, windowWidth - 60);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [logoUrl, setLogoUrl] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [businessName, setBusinessName] = useState('');
  const [contactPersonName, setContactPersonName] = useState('');
  const [description, setDescription] = useState('');
  const [industry, setIndustry] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  // Both phones stored as local-digits-only (the prefix comes from the
  // country picker and is glued back together at save time). The "touched"
  // flag tracks whether the admin has manually edited the public contact
  // phone — until they do, it mirrors the account phone they just typed,
  // matching the spec "fill contact phone same as phone … and if he wants
  // he can change it itself".
  const [phoneDigits, setPhoneDigits] = useState('');
  const [contactPhoneDigits, setContactPhoneDigits] = useState('');
  const [contactPhoneTouched, setContactPhoneTouched] = useState(false);
  const [businessAddress, setBusinessAddress] = useState('');
  const [businessCity, setBusinessCity] = useState('');
  const [businessCountry, setBusinessCountry] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [taxId, setTaxId] = useState('');
  const [companySize, setCompanySize] = useState('');
  const [foundedYear, setFoundedYear] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  const [inAppNotifications, setInAppNotifications] = useState(true);
  const [pushNotifications, setPushNotifications] = useState(false);

  const [subscription, setSubscription] = useState<Subscription | null>(null);

  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Build headers per call from the live Supabase session — was previously a
  // hardcoded sentinel that 401'd every authenticated call.
  const buildHeaders = async (): Promise<Record<string, string>> => {
    const token = await getAccessToken();
    return token
      ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      : { 'Content-Type': 'application/json' };
  };

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const headers = await buildHeaders();

      const profileResponse = await fetch(`${API_URL}/api/businesses/me`, {
        headers,
      });

      if (profileResponse.ok) {
        const data = await profileResponse.json();

        setLogoUrl(data.logoUrl || '');
        setBusinessName(data.businessName || '');
        setContactPersonName(data.contactPersonName || '');
        setDescription(data.description || '');
        setIndustry(data.industry || '');
        setWebsiteUrl(data.websiteUrl || '');
        setContactEmail(data.contactEmail || data.email || '');

        // Phones are stored on the backend as full strings like
        // "+35569…". Strip the matching country prefix off so the
        // PhoneField below only shows local digits — the prefix is
        // rendered from the selected country, glued back on save.
        const country = (data.businessCountry || '').trim();
        const meta = country
          ? COUNTRIES.find((c) => c.name === country)
          : undefined;
        const cc = meta?.callingCode;
        const stripCc = (raw: string) => {
          if (!raw) return '';
          if (cc && raw.startsWith(`+${cc}`)) return raw.slice(cc.length + 1);
          return raw.startsWith('+') ? raw : raw;
        };
        setPhoneDigits(stripCc(data.phone || ''));
        setContactPhoneDigits(stripCc(data.contactPhone || ''));
        // If the stored contact phone differs from the account phone the
        // admin has clearly customised it — mark touched so we don't
        // overwrite their override the moment they edit account phone.
        setContactPhoneTouched(
          !!data.contactPhone && data.contactPhone !== data.phone,
        );

        setBusinessAddress(data.businessAddress || '');
        setBusinessCity(data.businessCity || '');
        setBusinessCountry(country);
        setPostalCode(data.postalCode || '');
        setTaxId(data.taxId || '');
        setCompanySize(data.companySize || '');
        setFoundedYear(data.foundedYear ? String(data.foundedYear) : '');
        setLatitude(data.latitude ? String(data.latitude) : '');
        setLongitude(data.longitude ? String(data.longitude) : '');
      }

      const subscriptionResponse = await fetch(
        `${API_URL}/api/subscriptions/me`,
        { headers }
      );

      if (subscriptionResponse.ok) {
        const subData = await subscriptionResponse.json();
        setSubscription(subData);
      }
    } catch (error) {
      console.log(error);
    } finally {
      setLoading(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Logo upload
  //
  // Web: file picker → upload to Supabase Storage `logos` bucket → set the
  // returned public URL on the form state. The logoUrl is then saved with
  // the rest of the profile when the user hits "Save Changes".
  //
  // Native: we don't have expo-image-picker installed, so the picker just
  // tells the user to use the web app to upload. This matches how
  // FilePicker behaves in the signup flow.
  // ─────────────────────────────────────────────────────────────────────────
  const onPickLogo = async () => {
    if (isWeb) {
      logoInputRef.current?.click();
      return;
    }
    try {
      setLogoUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        Alert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      const { pickAndUploadImage } = await import('@/lib/nativeUpload');
      const url = await pickAndUploadImage({
        bucket: 'logos',
        userId,
        filenameTag: 'logo',
      });
      if (url) setLogoUrl(url);
    } catch (err: any) {
      Alert.alert('Upload failed', err?.message ?? 'Please try again.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoChange = async (e: any) => {
    const file: File | undefined = e?.target?.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      Alert.alert('Too large', 'Logo must be 8 MB or smaller.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      Alert.alert('Wrong type', 'Logo must be an image (PNG or JPG).');
      return;
    }
    try {
      setLogoUploading(true);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) {
        Alert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      const ext = file.name.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.png';
      const path = `${userId}/${Date.now()}-logo${ext}`;
      const buf = await file.arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('logos')
        .upload(path, new Uint8Array(buf), {
          contentType: file.type,
          upsert: false,
        });
      if (upErr) {
        Alert.alert('Upload failed', upErr.message || 'Please try again.');
        return;
      }
      const { data } = supabase.storage.from('logos').getPublicUrl(path);
      setLogoUrl(data.publicUrl);
    } catch (err: any) {
      Alert.alert('Upload failed', err?.message || 'Please try again.');
    } finally {
      setLogoUploading(false);
      // Reset the input so picking the same filename again still fires onChange.
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const saveProfile = async () => {
    // Apply the SAME validation rules the signup form uses, so a
    // profile edit can never produce a row the signup form wouldn't
    // have accepted. Replaces an older ad-hoc if/Alert ladder that
    // (a) didn't validate phone, country, city, address, or postal
    // code AT ALL on save, (b) had its own weaker website URL +
    // email regexes that diverged from checkOptionalUrl /
    // checkEmail, and (c) used a bespoke "1800..now" founded-year
    // range that wouldn't accept "this year + 5" the way signup
    // does. Switching to firstError([...]) keeps the user-facing
    // message format identical (single popup with the first error)
    // while routing every field through the canonical validator.
    const meta = COUNTRIES.find((c) => c.name === businessCountry.trim());
    const cc = meta?.callingCode ?? '';
    const cca2 = meta?.cca2;
    const err = firstError([
      checkBusinessName(businessName),
      // Contact person name optional at signup; treat the same here.
      contactPersonName && contactPersonName.trim()
        ? checkName(contactPersonName, 'Contact person')
        : null,
      // Account phone — required.
      validatePhoneForCountry(phoneDigits, cc, cca2, true),
      // Contact phone — optional. Only validate if the user touched
      // it; otherwise it mirrors the account phone (and that one is
      // already validated above).
      contactPhoneTouched
        ? validatePhoneForCountry(contactPhoneDigits, cc, cca2, false)
        : null,
      checkOptionalUrl(websiteUrl, 'Website URL'),
      contactEmail && contactEmail.trim()
        ? checkEmail(contactEmail)
        : null,
      foundedYear && foundedYear.trim()
        ? checkYear(foundedYear, 'Founded year', 1800)
        : null,
      businessCountry && businessCountry.trim()
        ? checkAddressLine(businessCountry, 'Country')
        : 'Please pick your country from the list.',
      checkAddressLine(businessCity || '', 'City'),
      checkAddressLine(businessAddress || '', 'Address'),
      checkPostalCode(postalCode || '', businessCountry),
    ]);
    if (err) {
      Alert.alert('Heads up', err);
      return;
    }

    try {
      setSaving(true);

      // Recombine the local digits with the country's calling code into
      // the "+CCNNNNN" canonical shape the backend stores.
      const meta = COUNTRIES.find((c) => c.name === businessCountry.trim());
      const cc = meta?.callingCode ?? '';
      const join = (digits: string) => {
        const trimmed = digits.replace(/\s+/g, '').trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('+')) return trimmed;
        return cc ? `+${cc}${trimmed}` : trimmed;
      };

      const body = {
        businessName: businessName.trim(),
        contactPersonName: contactPersonName.trim(),
        phone: join(phoneDigits),
        description: description.trim() || null,
        industry: industry.trim() || null,
        websiteUrl: websiteUrl.trim() || null,
        contactEmail: contactEmail.trim() || null,
        // Contact phone gets the same prefix logic. If the admin never
        // touched it, mirror the account phone exactly.
        contactPhone: join(
          contactPhoneTouched ? contactPhoneDigits : phoneDigits,
        ),
        businessAddress: businessAddress.trim() || null,
        businessCity: businessCity.trim() || null,
        businessCountry: businessCountry.trim() || null,
        postalCode: postalCode.trim() || null,
        taxId: taxId.trim() || null,
        companySize: companySize || null,
        foundedYear: foundedYear ? Number(foundedYear) : null,
        logoUrl: logoUrl.trim() || null,
        latitude: latitude ? Number(latitude) : null,
        longitude: longitude ? Number(longitude) : null,
      };

      const headers = await buildHeaders();
      const response = await fetch(`${API_URL}/api/businesses/me`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw new Error('Failed to save profile');
      }

      Alert.alert('Success', 'Profile updated successfully.');
      router.back();
    } catch (error) {
      console.log(error);
      Alert.alert('Error', 'Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  const cancelSubscription = async () => {
    // Short-circuit if the user has already cancelled — re-pressing the
    // button shouldn't re-confirm or fire another DELETE. We surface a
    // friendly popup ("you've already cancelled…") so the user knows the
    // action is a no-op.
    const periodEnd = subscription?.currentPeriodEnd
      ? new Date(subscription.currentPeriodEnd).toLocaleDateString()
      : '';
    if (subscription?.cancelAtPeriodEnd) {
      const message = periodEnd
        ? `You have already cancelled this subscription. You'll keep full access until ${periodEnd}.`
        : 'You have already cancelled this subscription.';
      // Both web and native go through prettyAlert — single branded
      // pink modal instead of the OS-native popup that used to
      // surface on web. Matches the rest of the page.
      await prettyAlert({ title: 'Already cancelled', message, kind: 'info' });
      return;
    }

    // Confirm first — cancellation is non-trivial and surprises the user
    // if the button is one click. After the confirm, hit DELETE
    // /api/subscriptions/me which on the backend just flips
    // cancelAtPeriodEnd=true (the user keeps access until the period ends).
    const confirmMsg =
      `Cancel your subscription? You'll keep full access until ${periodEnd || 'the end of the current period'}, and after that you'll need to pick a plan again to renew.`;
    const ok = await prettyAlert({
      title: 'Cancel subscription?',
      message: confirmMsg,
      kind: 'warning',
      confirm: true,
      okText: 'Cancel subscription',
      cancelText: 'Keep it',
    });
    if (!ok) return;

    try {
      const headers = await buildHeaders();
      const response = await fetch(`${API_URL}/api/subscriptions/me`, {
        method: 'DELETE',
        headers,
      });

      if (!response.ok) {
        throw new Error('Failed to cancel subscription');
      }

      Alert.alert(
        'Subscription cancelled',
        periodEnd
          ? `You'll keep access until ${periodEnd}. Pick a plan again before that date to keep your account active.`
          : "We've cancelled your subscription. You can pick a new plan any time to renew.",
      );
      // Refresh so the badge next to "Next billing date" updates.
      loadData();
    } catch (error) {
      console.log(error);
      Alert.alert('Error', 'Could not cancel subscription.');
    }
  };

  const submitPasswordChange = async () => {
    if (!currentPassword || !newPassword || !confirmNewPassword) {
      Alert.alert('Missing fields', 'Please fill all password fields.');
      return;
    }
    const pwErr = checkPassword(newPassword);
    if (pwErr) { Alert.alert('Password rule', pwErr); return; }
    if (newPassword !== confirmNewPassword) {
      Alert.alert('Error', 'New passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      Alert.alert('Error', 'New password must be different from the current one.');
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const email = session?.user?.email;
      if (!email) {
        Alert.alert('Sign in required', 'Please sign in again and retry.');
        return;
      }
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (signInErr) {
        Alert.alert('Wrong password', 'The current password you entered is not correct.');
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updateErr) {
        Alert.alert('Could not update', updateErr.message || 'Please try again.');
        return;
      }

      Alert.alert('Success', 'Password updated.');
      setPasswordModalVisible(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'Could not update password.');
    }
  };

  const deleteAccount = async () => {
    try {
      const headers = await buildHeaders();
      const response = await fetch(`${API_URL}/api/businesses/me`, {
        method: 'DELETE',
        headers,
      });

      if (!response.ok) {
        throw new Error('Failed to delete account');
      }

      // Optimistic sign-out: navigate first, clear local session
      // synchronously, then invalidate the server session in the
      // background. Awaiting `supabase.auth.signOut()` here used to
      // pin the user on this page for the 400-800 ms round-trip,
      // which felt broken right after the account-was-deleted toast.
      signOutAndGo(() => {
        Alert.alert('Deleted', 'Your account has been deleted.');
        router.replace('/' as any);
      });
    } catch (error) {
      console.log(error);
      Alert.alert('Error', 'Could not delete account.');
    }
  };

  // Optimistic sign-out — see signOutAndGo in lib/supabase.ts. The
  // previous `await signOut(); then navigate` was a 400-800 ms blocking
  // round-trip; now navigation is instant and the server-side
  // invalidation happens in the background.
  const logout = () => {
    signOutAndGo(() => router.replace('/' as any));
  };

  const switchPlan = () => {
    router.push({
      pathname: '/choose-plan',
      params: { type: 'business' },
    });
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={PINK} />
      </View>
    );
  }

  const pushDisabled = Platform.OS === 'ios' || Platform.OS === 'web';

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      // 'handled' so taps on the city autocomplete dropdown rows are
      // not eaten by the keyboard-dismiss gesture on mobile.
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        {/* Back-arrow header — arrow + "Edit profile" inline, as the
            user requested. The previous close X felt like a modal
            dismiss; the arrow makes it explicit that this page is
            part of the navigation stack. */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backRow}
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color="#FF0A6C" />
            <Text style={styles.title}>Edit profile</Text>
          </Pressable>
          <Text style={styles.subtitle}>
            Same rules as signup. Required fields are marked with{' '}
            <Text style={styles.required}>*</Text>.
          </Text>
        </View>

        {/* ── 1. Logo (full row) ── */}
        <View style={[styles.section, styles.sectionFull]}>
          <SectionHeader icon="image-outline" title="Business logo" />

          <Pressable style={styles.uploadBox} onPress={onPickLogo}>
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={styles.logoPreview} />
            ) : (
              <View style={styles.logoEmpty}>
                <Text style={styles.uploadEmoji}>📷</Text>
              </View>
            )}

            {logoUploading ? (
              <ActivityIndicator color={PINK} />
            ) : (
              <Text style={styles.uploadText}>
                {logoUrl ? 'Tap to change logo' : 'Tap to upload logo'}
              </Text>
            )}
            <Text style={styles.uploadHint}>
              PNG or JPG, up to 8 MB. The logo appears on your public profile
              and on every job you post.
            </Text>
          </Pressable>

          {isWeb ? (
            <input
              ref={logoInputRef as any}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleLogoChange}
            />
          ) : null}
        </View>

        {/* ── 2. Identity (half) ── */}
        <View style={styles.section}>
          <SectionHeader icon="business-outline" title="Identity" />
          <Field
            label="Business Name"
            required
            hint="The legal or trading name of your company."
            placeholder="e.g. Acme Albania Sh.p.k."
            value={businessName}
            onChangeText={setBusinessName}
          />

          <Field
            label="Contact Person Name"
            required
            hint="Person workers should reach out to with questions."
            placeholder="e.g. Marie Hoxha"
            value={contactPersonName}
            onChangeText={setContactPersonName}
          />

          <Field
            label="Description"
            hint="What does your business do? 2–4 sentences."
            placeholder="We're a logistics company based in Tirana…"
            value={description}
            onChangeText={setDescription}
            multiline
          />

          <Field
            label="Industry"
            hint="One short label — e.g. Tech, Hospitality, Retail."
            placeholder="e.g. Tech"
            value={industry}
            onChangeText={setIndustry}
          />
        </View>

        {/* ── 3. Public contact (half) ── */}
        <View style={styles.section}>
          <SectionHeader icon="call-outline" title="Public contact" />
          <Field
            label="Website URL"
            hint="Must start with http:// or https://"
            placeholder="https://example.com"
            value={websiteUrl}
            onChangeText={setWebsiteUrl}
            keyboardType="url"
            autoCapitalize="none"
          />

          <Field
            label="Contact Email"
            hint="Public email shown on your profile so workers can reach you."
            placeholder="contact@example.com"
            value={contactEmail}
            onChangeText={setContactEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          {/* Phones live here too, but depend on the country picker
              below — render them inside the IIFE that already reads
              `businessCountry` so the prefix + validation switch as
              soon as the country changes. */}
          {(() => {
            const meta = COUNTRIES.find((c) => c.name === businessCountry.trim());
            return (
              <>
                <PhoneField
                  label="Phone"
                  hint="Account phone — used for sign-in and verification. Pick a country in the Location section first."
                  countryCode={meta?.cca2}
                  callingCode={meta?.callingCode}
                  value={phoneDigits}
                  onChange={(digits) => {
                    setPhoneDigits(digits);
                    if (!contactPhoneTouched) {
                      setContactPhoneDigits(digits);
                    }
                  }}
                  labelStyle={styles.fieldLabel}
                  hintStyle={styles.fieldHint}
                />

                <PhoneField
                  label="Contact Phone"
                  hint="Public phone shown on your profile. Pre-filled from the account phone — edit if it should be different."
                  countryCode={meta?.cca2}
                  callingCode={meta?.callingCode}
                  value={contactPhoneDigits}
                  onChange={(digits) => {
                    setContactPhoneDigits(digits);
                    setContactPhoneTouched(true);
                  }}
                  labelStyle={styles.fieldLabel}
                  hintStyle={styles.fieldHint}
                />
              </>
            );
          })()}
        </View>

        {/* ── 4. Location (half) ── */}
        <View style={styles.section}>
          <SectionHeader icon="location-outline" title="Location" />

          <CountryField
            label="Business Country"
            hint="Pick from the list. Used for filtering and tax info."
            value={businessCountry}
            onSelect={(name) => setBusinessCountry(name)}
            labelStyle={styles.fieldLabel}
            hintStyle={styles.fieldHint}
            // Match the surrounding Field inputs — same light-grey
            // background, soft border, and identical height/width so
            // Country sits flush with Postal Code / Address below it
            // instead of looking like a narrower white pill.
            inputStyle={styles.formFieldInput}
          />

          {/* The wrapper + explicit pixel width on the input style is
              the only thing iOS reliably respects — `width: '100%'`
              alone wasn't preventing the TextInput from hugging the
              selected city's text. The wrapper is `width: '100%'`
              and the inputStyle override adds a hard pixel width
              derived from useWindowDimensions, so the city field
              always fills the screen the way every other field
              does. */}
          <View style={{ width: '100%', alignSelf: 'stretch' }}>
            <CityField
              label="Business City"
              hint="City where you're based — used to filter jobs by location."
              countryCode={
                COUNTRIES.find((c) => c.name === businessCountry.trim())?.cca2
              }
              value={businessCity}
              onChange={setBusinessCity}
              labelStyle={styles.fieldLabel}
              hintStyle={styles.fieldHint}
              inputStyle={[
                styles.formFieldInput,
                cityFieldWidth != null ? { width: cityFieldWidth } : null,
              ]}
            />
          </View>

          <Field
            label="Postal Code"
            hint="Optional. Some countries use letters, that's fine."
            placeholder="e.g. 1001"
            value={postalCode}
            onChangeText={setPostalCode}
          />

          <Field
            label="Business Address"
            hint="Street, building, floor — what someone would type into Google Maps."
            placeholder="Rruga Ismail Qemali 12, Tirana"
            value={businessAddress}
            onChangeText={setBusinessAddress}
          />
        </View>

        {/* ── 5. Business details (half) ── */}
        <View style={styles.section}>
          <SectionHeader icon="briefcase-outline" title="Business details" />

          <Field
            label="Tax ID"
            hint="VAT / NIPT / EIN — whatever your country calls it."
            placeholder="e.g. K12345678L"
            value={taxId}
            onChangeText={setTaxId}
          />

          <Text style={styles.fieldLabel}>Company Size</Text>
          <Text style={styles.fieldHint}>
            Pick the bracket that best matches your headcount.
          </Text>
          <View style={styles.optionsWrap}>
            {companySizes.map((size) => (
              <Pressable
                key={size}
                style={[
                  styles.optionButton,
                  companySize === size && styles.optionButtonActive,
                ]}
                onPress={() => setCompanySize(size)}
              >
                <Text
                  style={[
                    styles.optionText,
                    companySize === size && styles.optionTextActive,
                  ]}
                >
                  {size}
                </Text>
              </Pressable>
            ))}
          </View>

          <Field
            label="Founded Year"
            hint={`Between 1800 and ${new Date().getFullYear()}.`}
            placeholder="e.g. 2018"
            value={foundedYear}
            onChangeText={setFoundedYear}
            keyboardType="numeric"
          />
        </View>

        {/* ── 6. Map (full row) ── */}
        <View style={[styles.section, styles.sectionFull]}>
          <SectionHeader icon="map-outline" title="Business location on map" />
          <Text style={styles.fieldHint}>
            Tap on the map or type coordinates to mark the exact spot — used
            so nearby workers can find you.
          </Text>

          <View style={styles.mapBox}>
            {/* Map height is generous enough on phones to make pin
                dropping comfortable but still leaves room for the lat
                / long inputs below it on a single screen. Web stays
                at 360 to use the desktop viewport's vertical space.
                The native variant of BusinessLocationMap measures its
                own container and only mounts the MapView once a real
                size is known — that's what makes the map reliably
                paint on iOS where it used to come up blank. */}
            <BusinessLocationMap
              latitude={latitude}
              longitude={longitude}
              onLocationChange={(lat, lng) => {
                setLatitude(lat);
                setLongitude(lng);
              }}
              height={isWeb ? 360 : 280}
            />
          </View>

          {/* Lat / Long side-by-side on both web and mobile. The earlier
              column-on-mobile layout combined with flex:1 wrappers was
              causing the longitude field to render at 0 height on iOS
              (no fixed parent height to flex against), so users only
              saw the latitude input. flexBasis 0 + flex 1 gives both
              an equal share of the row, and removing the wrapper
              `flex:1` Views lets each Field measure its own height. */}
          <View style={styles.latLngRow}>
            <View style={styles.latLngCol}>
              <Field
                label="Latitude"
                hint="From -90 to 90."
                placeholder="e.g. 41.3275"
                value={latitude}
                onChangeText={setLatitude}
                keyboardType="numeric"
                noMargin
              />
            </View>
            <View style={styles.latLngCol}>
              <Field
                label="Longitude"
                hint="From -180 to 180."
                placeholder="e.g. 19.8187"
                value={longitude}
                onChangeText={setLongitude}
                keyboardType="numeric"
                noMargin
              />
            </View>
          </View>
        </View>

        {/* ── 7. Notifications (half) ── */}
        <View style={styles.section}>
          <SectionHeader icon="notifications-outline" title="Notification settings" />

          <View style={styles.notificationRow}>
            <View style={styles.notificationNameBox}>
              <Text style={styles.notificationName}>In-App Notifications</Text>
              <Text style={styles.notificationDescription}>
                Show notifications inside the app.
              </Text>
            </View>

            {/* Light-pink contour around the Switch so the OFF state
                is visible on a light background — native Switch can't
                carry a border so we add one via the wrapper. */}
            <View
              style={[
                styles.toggleWrap,
                inAppNotifications && styles.toggleWrapOn,
              ]}
            >
              <Switch
                value={inAppNotifications}
                onValueChange={setInAppNotifications}
                trackColor={{ false: '#FFE4EE', true: '#FFB3CF' }}
                thumbColor={inAppNotifications ? PINK : '#FFFFFF'}
                ios_backgroundColor="#FFE4EE"
              />
            </View>
          </View>

          <View style={styles.notificationRow}>
            <View style={styles.notificationNameBox}>
              <Text style={styles.notificationName}>Push Notifications</Text>
              <Text style={styles.notificationDescription}>
                {pushDisabled ? 'Android only' : 'Receive phone notifications.'}
              </Text>
            </View>

            <View
              style={[
                styles.toggleWrap,
                pushNotifications && styles.toggleWrapOn,
              ]}
            >
              <Switch
                value={pushNotifications}
                disabled={pushDisabled}
                onValueChange={setPushNotifications}
                trackColor={{ false: '#FFE4EE', true: '#FFB3CF' }}
                thumbColor={
                  pushDisabled ? '#BDBDBD' : pushNotifications ? PINK : '#FFFFFF'
                }
                ios_backgroundColor="#FFE4EE"
              />
            </View>
          </View>
        </View>

        {/* ── 8. Subscription (half) ── */}
        <View style={styles.section}>
          <SectionHeader icon="card-outline" title="Subscription" />

          <View style={styles.subscriptionBox}>
            {subscription ? (
              <>
                <Text style={styles.subInfo}>
                  Current plan: {formatText(subscription.planType)}
                </Text>
                <Text style={styles.subInfo}>
                  Price: {subscription.amount} {subscription.currency}
                </Text>
                <Text style={styles.subInfo}>
                  Next billing date: {formatDate(subscription.currentPeriodEnd)}
                </Text>
                {/* When the user has clicked Cancel, the backend keeps
                    the subscription row but flips cancelAtPeriodEnd to
                    true. The pink note sits in its own row directly
                    under the date so it reads as a caption tied to
                    that line, not as a stretched parenthetical. */}
                {subscription.cancelAtPeriodEnd ? (
                  <Text style={styles.subInfoCancelled}>
                    Subscription cancelled — renew by this date to keep
                    your account active
                  </Text>
                ) : null}
                <Text style={styles.subInfo}>
                  Payment provider: {formatText(subscription.paymentProvider)}
                </Text>
              </>
            ) : (
              <Text style={styles.emptyText}>No subscription found.</Text>
            )}

            <View style={styles.buttonRow}>
              <Pressable style={styles.secondaryButton} onPress={switchPlan}>
                <Text style={styles.secondaryText}>
                  {subscription ? 'Switch Plan' : 'Choose Plan'}
                </Text>
              </Pressable>

              {subscription && (
                <Pressable
                  style={styles.dangerLightButton}
                  onPress={cancelSubscription}
                >
                  <Text style={styles.dangerLightText}>
                    Cancel Subscription
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>

        <View style={styles.buttonRow}>
          <Pressable
            style={styles.primaryButton}
            onPress={saveProfile}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryText}>Save Changes</Text>
            )}
          </Pressable>

          <Pressable
            style={styles.secondaryButton}
            onPress={() => setPasswordModalVisible(true)}
          >
            <Text style={styles.secondaryText}>Change Password</Text>
          </Pressable>
        </View>

        <View style={styles.buttonRow}>
          <Pressable style={styles.secondaryButton} onPress={logout}>
            <Text style={styles.secondaryText}>Sign Out</Text>
          </Pressable>

          <Pressable
            style={styles.dangerLightButton}
            onPress={() => setDeleteModalVisible(true)}
          >
            <Text style={styles.dangerLightText}>Delete Account</Text>
          </Pressable>
        </View>
      </View>

      <Modal
        visible={passwordModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPasswordModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.smallModal}>
            <Text style={styles.modalTitle}>Change Password</Text>

            <Text style={styles.modalLabel}>Current Password</Text>
            <TextInput
              style={styles.modalInput}
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
            />

            <Text style={styles.modalLabel}>New Password</Text>
            <TextInput
              style={styles.modalInput}
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
            />

            <Text style={styles.modalLabel}>Confirm New Password</Text>
            <TextInput
              style={styles.modalInput}
              secureTextEntry
              value={confirmNewPassword}
              onChangeText={setConfirmNewPassword}
            />

            <View style={styles.modalButtonRow}>
              <Pressable
                style={styles.modalCancelButton}
                onPress={() => setPasswordModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                style={styles.modalPinkButton}
                onPress={submitPasswordChange}
              >
                <Text style={styles.modalPinkText}>Update Password</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={deleteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.smallModal}>
            <Text style={styles.modalTitle}>Delete Account</Text>

            <Text style={styles.deleteText}>
              Are you sure you want to delete your account? This action cannot
              be undone and all your data will be permanently deleted.
            </Text>

            <View style={styles.modalButtonRow}>
              <Pressable
                style={styles.modalCancelButton}
                onPress={() => setDeleteModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>

              <Pressable style={styles.modalDangerButton} onPress={deleteAccount}>
                <Text style={styles.modalDangerText}>Delete Account</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

// Reusable labeled input component — same pattern the signup form uses so
// the edit-profile screen explains every field instead of being a wall of
// placeholder-only inputs.
/** Pink-icon-tile + bold title row used at the top of each section card
 *  so the edit-profile form reads as small organised pieces with matching
 *  visual headers, instead of an unstyled `<Text>` for each Section. */
function SectionHeader({
  icon,
  title,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
}) {
  return (
    <View style={styles.sectionHeaderRow}>
      <View style={styles.sectionIconBox}>
        <Ionicons name={icon} size={15} color={PINK} />
      </View>
      <Text style={styles.sectionHeaderTitle}>{title}</Text>
    </View>
  );
}

function Field({
  label,
  hint,
  required,
  multiline,
  noMargin,
  ...inputProps
}: {
  label: string;
  hint?: string;
  required?: boolean;
  multiline?: boolean;
  noMargin?: boolean;
} & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={noMargin ? null : styles.fieldBlock}>
      <Text style={styles.fieldLabel}>
        {label} {required ? <Text style={styles.required}>*</Text> : null}
      </Text>
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
      <TextInput
        style={[styles.input, multiline && styles.textarea]}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        placeholderTextColor="#9CA3AF"
        {...inputProps}
      />
    </View>
  );
}

function formatText(text: string) {
  return text
    .replace(/_/g, ' ')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDate(date: string) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString();
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 35 : 14,
    // Trimmed from 100 → 36 so the form's last container (Save /
    // Sign Out actions) lands inside the visible screen edge with
    // just a small breathing space below, instead of pushing the
    // page far past the bottom of the viewport on mobile.
    paddingBottom: isWeb ? 35 : 36,
    alignItems: 'center',
  },
  center: {
    flex: 1,
    backgroundColor: '#FFF7FB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Flex-wrap row container — sections flow 2-up on web, stack on
  // mobile via the section flexBasis below. Avatar / map / buttons span
  // the full row (flexBasis 100%).
  card: {
    width: '100%',
    maxWidth: 1200,
    flexDirection: isWeb ? 'row' : 'column',
    flexWrap: 'wrap',
    backgroundColor: 'transparent',
    padding: 0,
    gap: 10,
    // Stretch so a half-section that's shorter than its row partner
    // grows to match the taller card's height instead of leaving a
    // ragged gap. Each Section renders as a flex column inside its
    // half so the inner content still flows top-to-bottom.
    alignItems: 'stretch',
  },
  // Stacked header — back arrow + title inline on top, subtitle
  // underneath. Spans the full row of the flex-wrap card.
  header: {
    width: '100%',
    flexBasis: '100%',
    marginBottom: 18,
  },
  // Tap target for "go back" — arrow + heading sit together so the
  // arrow doesn't read as decoration.
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  title: {
    // Smaller on mobile so the header doesn't dominate the screen.
    fontSize: isWeb ? 26 : 20,
    fontWeight: '900',
    color: '#100525',
  },
  subtitle: {
    marginTop: 6,
    color: '#777',
    fontWeight: '700',
  },
  required: {
    color: PINK,
    fontWeight: '900',
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 24,
    fontWeight: '900',
    color: '#777',
  },
  // Tighter on mobile so the upload area doesn't take half the
  // viewport.
  uploadBox: {
    minHeight: isWeb ? 140 : 110,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: PINK,
    borderRadius: 18,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    padding: isWeb ? 18 : 14,
    gap: 8,
  },
  logoEmpty: {
    width: isWeb ? 80 : 60,
    height: isWeb ? 80 : 60,
    borderRadius: isWeb ? 40 : 30,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#FFB3CF',
  },
  logoPreview: {
    width: isWeb ? 96 : 72,
    height: isWeb ? 96 : 72,
    borderRadius: 16,
    marginBottom: 4,
  },
  uploadEmoji: {
    fontSize: 32,
  },
  uploadText: {
    color: PINK,
    fontWeight: '900',
    fontSize: 15,
  },
  uploadHint: {
    color: '#777',
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  fieldBlock: {
    marginBottom: 6,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: '#6B7280',
    marginTop: 4,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  fieldHint: {
    fontSize: 11.5,
    color: '#6B7280',
    lineHeight: 16,
    marginBottom: 6,
  },
  input: {
    width: '100%',
    minHeight: 40,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 12.5,
    color: '#100525',
    backgroundColor: '#FAFAFD',
    marginBottom: 8,
  },
  // Shared override passed to CountryField / CityField so their inner
  // input boxes match every other Field in this form — same light-grey
  // background, same soft contour, same height and edges. Without this
  // those two inputs render as white pills, which the user flagged as
  // "why are some white some grey, and country/city look smaller".
  // alignSelf:'stretch' guarantees the TextInput fills its parent on
  // mobile (RN's TextInput sometimes ignores width:'100%' on iOS).
  formFieldInput: {
    width: '100%',
    alignSelf: 'stretch',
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
    minHeight: 90,
    paddingTop: 9,
    textAlignVertical: 'top',
  },
  optionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  optionButton: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 15,
    backgroundColor: '#F1F1F6',
  },
  optionButtonActive: {
    backgroundColor: PINK,
  },
  optionText: {
    color: '#555',
    fontWeight: '800',
  },
  optionTextActive: {
    color: '#FFFFFF',
  },
  // Pink-accented section card. ~49% width on web so two sections sit
  // side-by-side; full width on mobile. Bumped contour from #FFE9F2
  // (barely visible) to #FFD8E7 (1.5 px) plus a pink-tinted shadow so
  // each card reads as its own surface instead of fading into the
  // soft-pink page — fixes the "emphasize each container more"
  // feedback.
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
  // Pink-icon-tile + title row that goes at the top of every section
  // card. Replaces the unstyled <Text style={sectionTitle}> blocks so
  // each container reads as an organised group.
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingBottom: 10,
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
  sectionHeaderTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: '#FFE9F2',
  },
  // Wrapper for the editable map. We no longer set a `height` here
  // because BusinessLocationMap drives its own pixel height via its
  // `height` prop — that's what react-native-maps actually needs to
  // paint reliably.
  //
  // ⚠ NO `overflow: 'hidden'` on mobile. Clipping the direct parent of
  // a react-native-maps MapView on iOS hides the native MKMapView
  // under the clipping layer and produces the "blank map until a
  // re-layout" bug the user reported. The native variant of
  // BusinessLocationMap carries its own inner rounded-corner clip
  // (only mounted once the container has measured itself), so we don't
  // need overflow:hidden here. Web is unaffected — kept overflow on
  // web because the web map uses an iframe and benefits from the clip.
  mapBox: {
    alignSelf: 'stretch',
    width: '100%',
    borderRadius: 18,
    overflow: isWeb ? 'hidden' : 'visible',
    borderWidth: 1,
    borderColor: '#E2E2EA',
    marginBottom: 14,
    backgroundColor: '#F1F1F6',
    position: 'relative',
  },
  twoColumn: {
    flexDirection: isWeb ? 'row' : 'column',
    gap: isWeb ? 12 : 0,
    marginBottom: 6,
  },
  // Lat / long row — always side-by-side on both web and mobile so
  // the longitude input is always visible. flexBasis 0 + flex 1
  // distributes the row's width evenly.
  latLngRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 6,
  },
  latLngCol: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  notificationRow: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  notificationNameBox: {
    flex: 1,
  },
  notificationName: {
    color: '#100525',
    fontWeight: '900',
    fontSize: 15,
  },
  notificationDescription: {
    marginTop: 5,
    color: '#777',
    fontWeight: '700',
    fontSize: 12,
  },
  // Pink contour wrapper around every notification Switch so the OFF
  // state is visible against the light card background. Deeper pink
  // border + soft pink wash when ON, signalling "engaged".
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
  subscriptionBox: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 16,
    padding: 14,
  },
  subInfo: {
    color: '#100525',
    fontWeight: '800',
    marginBottom: 8,
  },
  // Renewal caption that sits directly under the "Next billing date"
  // row when the subscription is cancelled. Pink so it reads as a
  // warning, small so it doesn't dominate the section.
  subInfoCancelled: {
    color: '#FF0A6C',
    fontWeight: '700',
    fontSize: 11.5,
    marginTop: 2,
    marginBottom: 8,
    lineHeight: 15,
  },
  // Action button rows — span the full row in the flex-wrap grid.
  buttonRow: {
    width: '100%',
    flexBasis: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  primaryButton: {
    flex: 1,
    flexBasis: '48%',
    height: 40,
    backgroundColor: PINK,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
  },
  // Change Password + Sign Out — user asked for white buttons (was a
  // grey #F1F1F6 fill, which read as "disabled" against the rest of
  // the pink-accented design). Now: white fill, pink contour, pink
  // text — same family as the other "secondary" pills in the app.
  secondaryButton: {
    flex: 1,
    flexBasis: '48%',
    height: 40,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 12,
  },
  dangerLightButton: {
    flex: 1,
    flexBasis: '48%',
    height: 40,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#DC2626',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerLightText: {
    color: '#DC2626',
    fontWeight: '900',
    fontSize: 12,
  },
  emptyText: {
    color: '#777',
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  smallModal: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
  },
  modalTitle: {
    fontSize: 22,
    color: '#100525',
    fontWeight: '900',
    marginBottom: 16,
  },
  modalLabel: {
    fontSize: 13,
    color: '#100525',
    fontWeight: '800',
    marginBottom: 6,
  },
  modalInput: {
    height: 48,
    borderWidth: 1,
    borderColor: '#E2E2EA',
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 14,
    backgroundColor: '#FAFAFD',
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  modalCancelButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    color: '#555',
    fontWeight: '900',
  },
  modalPinkButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPinkText: {
    color: '#FFFFFF',
    fontWeight: '900',
    textAlign: 'center',
  },
  modalDangerButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#FF3B5C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDangerText: {
    color: '#FFFFFF',
    fontWeight: '900',
    textAlign: 'center',
  },
  deleteText: {
    color: '#555',
    fontWeight: '600',
    lineHeight: 22,
    marginBottom: 12,
  },
});
