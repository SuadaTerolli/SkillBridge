import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import CityField from '@/components/CityField';
import CountryField from '@/components/CountryField';
import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { COUNTRIES } from '@/lib/countries';
import { pushRecentJob } from '@/lib/recentJobsBus';

const isWeb = Platform.OS === 'web';

const API_URL = API_BASE_URL;

const wageTypes = ['Hourly', 'Daily', 'Weekly', 'Monthly', 'Fixed'];
const workModes = ['On-site', 'Remote', 'Hybrid'];

type Skill = {
  id: number;
  name: string;
};

type AddedSkill = Skill & {
  required: boolean;
};

export default function PostNewJobScreen() {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [requirements, setRequirements] = useState('');
  const [location, setLocation] = useState('');

  // Job location is autofilled from the business's own city / country /
  // address on mount, but the user can overwrite for a job that's actually
  // somewhere else.
  const [jobCity, setJobCity] = useState('');
  const [jobCountry, setJobCountry] = useState('');
  const [jobAddress, setJobAddress] = useState('');

  const [workMode, setWorkMode] = useState('On-site');

  const [wageAmount, setWageAmount] = useState('');
  // Wage type is OPTIONAL. Starts empty so the form lands with no chip
  // selected; tapping a chip selects it, tapping it again clears the
  // selection. The submit handler sends null to the backend when this
  // is blank — Spring then defaults the job to HOURLY internally.
  const [wageType, setWageType] = useState('');
  // Start empty so the EUR placeholder shows in grey instead of pre-filling
  // black text. We coerce blank → "EUR" at submit time so the backend still
  // gets a valid ISO code.
  const [currency, setCurrency] = useState('');

  const [estimatedHoursPerWeek, setEstimatedHoursPerWeek] = useState('');
  const [estimatedDurationDays, setEstimatedDurationDays] = useState('');

  const [startDate, setStartDate] = useState('');
  const [deadline, setDeadline] = useState('');

  const [skillSearch, setSkillSearch] = useState('');
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [skills, setSkills] = useState<AddedSkill[]>([]);

  const [loadingSkills, setLoadingSkills] = useState(false);
  const [posting, setPosting] = useState(false);

  // NOTE: pending skill chips intentionally NOT shown on this page.
  // Pending suggestions belong to the specific job they were requested
  // for (see PendingSkill.targetJobId) — they surface on the job detail
  // page once that job exists. On *this* page the job doesn't exist
  // yet, so there's nothing to attach a pending skill to.

  // Multi-step state — same pattern as register-student / register-business.
  // The form lives on one route but renders in five logical steps with a
  // progress bar + Next/Back at the bottom. Each step has its own
  // validator so the user can't skip required fields.
  const [step, setStep] = useState(0);
  const STEP_TITLES = [
    'Basics',
    'Location',
    'Pay',
    'Timeline',
    'Skills',
  ];

  const showStepError = (msg: string) => {
    // Branded pink modal instead of the bare native dialog. Same
    // promise-shape interface, but rendered through PrettyAlertHost.
    prettyAlert({
      title: 'Please review this step',
      message: msg,
      kind: 'warning',
    });
  };

  /** Per-step validation. Returns the first error message, or null if OK. */
  const validateStep = (s: number): string | null => {
    if (s === 0) {
      if (!title.trim()) return 'Please fill in the Job Title.';
      if (title.trim().length > 255) return 'Job title must be 255 characters or less.';
      if (!description.trim()) return 'Please fill in the Description.';
      if (description.trim().length < 30) {
        return 'Please write at least 30 characters describing what the job involves.';
      }
      return null;
    }
    // Location & pay & timeline are all optional at step level — only the
    // shape is validated. Wage type is optional (blank → backend defaults
    // to HOURLY) so step 2 is always valid; currency must be 3 letters
    // if filled in.
    if (s === 2) {
      if (currency.trim() && currency.trim().length !== 3) {
        return 'Currency must be a 3-letter ISO code like EUR, USD, or ALL.';
      }
      if (wageAmount.trim()) {
        const n = Number(wageAmount);
        if (Number.isNaN(n) || n <= 0) {
          return 'Wage amount must be a positive number, or blank for unpaid roles.';
        }
      }
      return null;
    }
    if (s === 3) {
      if (estimatedHoursPerWeek.trim()) {
        const n = Number(estimatedHoursPerWeek);
        if (Number.isNaN(n) || n < 1 || n > 80) {
          return 'Hours per week must be between 1 and 80.';
        }
      }
      if (estimatedDurationDays.trim()) {
        const n = Number(estimatedDurationDays);
        if (Number.isNaN(n) || n < 1) {
          return 'Duration must be a positive number of days.';
        }
      }
      if (startDate && convertDateToApiFormat(startDate) === undefined) {
        return 'Start date must be in DD/MM/YYYY format.';
      }
      if (deadline && convertDateToApiFormat(deadline) === undefined) {
        return 'Application deadline must be in DD/MM/YYYY format.';
      }
      return null;
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) { showStepError(err); return; }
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
      router.back();
    }
  };

  // Skill-suggestion box was REMOVED from this page on purpose. A
  // pending skill submission has to be tied to the specific job it's
  // for (PendingSkill.targetJobId) so it can surface as a chip on
  // that job's detail page until an admin approves. From this page
  // the job doesn't exist yet, so there's no targetJobId — businesses
  // should pick from the master list during posting, then use the
  // "Suggest a skill" form on the job detail page after the job is
  // created if they realise something is missing.

  useEffect(() => {
    fetchSkills();
    prefillLocationFromBusiness();
  }, []);

  // Read /api/businesses/me on mount and seed the job location fields with
  // the business's own city / country / address. The user can edit any of
  // the three before submitting; the backend honours whatever the request
  // holds (and falls back to the business's value when blank).
  const prefillLocationFromBusiness = async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${API_URL}/api/businesses/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const me = await res.json();
      setJobCity((c) => c || me.businessCity || '');
      setJobCountry((c) => c || me.businessCountry || '');
      setJobAddress((c) => c || me.businessAddress || '');
    } catch { /* ignore — leaves fields blank, backend will fall back */ }
  };

  const fetchSkills = async () => {
    try {
      setLoadingSkills(true);

      const response = await fetch(`${API_URL}/api/skills`);

      if (!response.ok) {
        throw new Error('Failed to fetch skills');
      }

      const data = await response.json();
      setAllSkills(data);
    } catch (error) {
      console.log('Failed to fetch skills:', error);
      prettyAlert({
        title: 'Could not load skills',
        message: 'We couldn\'t fetch the skill list from the server. Try again in a moment.',
        kind: 'error',
      });
    } finally {
      setLoadingSkills(false);
    }
  };

  const filteredSkills = allSkills.filter(
    (skill) =>
      skill.name.toLowerCase().includes(skillSearch.toLowerCase()) &&
      !skills.some((s) => s.id === skill.id)
  );

  const addSkill = (skill: Skill) => {
    setSkills([...skills, { ...skill, required: true }]);
    setSkillSearch('');
  };

  const removeSkill = (skillId: number) => {
    setSkills(skills.filter((s) => s.id !== skillId));
  };

  const toggleSkillType = (skillId: number) => {
    setSkills(
      skills.map((s) =>
        s.id === skillId ? { ...s, required: !s.required } : s
      )
    );
  };

  // Converts "DD/MM/YYYY" -> "YYYY-MM-DD" for the backend LocalDate parser.
  // Returns null for blank input. Returns undefined for invalid input so the
  // caller can flag it as a validation error instead of silently sending
  // garbage that would 400 the request.
  const convertDateToApiFormat = (date: string): string | null | undefined => {
    if (!date.trim()) return null;
    const parts = date.split('/');
    if (parts.length !== 3) return undefined;
    const [day, month, year] = parts;
    if (!day || !month || !year) return undefined;
    if (year.length !== 4 || Number.isNaN(Number(year))) return undefined;
    if (Number.isNaN(Number(day)) || Number.isNaN(Number(month))) return undefined;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  };

  const handlePostJob = async () => {
    // Required-field rules now match what the backend's PostJobRequest
    // actually demands: title + description + wageType. Wage AMOUNT is
    // optional (volunteer / unpaid roles can have no fixed wage).
    if (!title.trim()) {
      prettyAlert({ title: 'Missing field', message: 'Please fill in the Job Title.', kind: 'warning' });
      return;
    }
    if (title.trim().length > 255) {
      prettyAlert({ title: 'Title too long', message: 'Job title must be 255 characters or less.', kind: 'warning' });
      return;
    }
    if (!description.trim()) {
      prettyAlert({ title: 'Missing field', message: 'Please fill in the Description.', kind: 'warning' });
      return;
    }
    if (description.trim().length < 30) {
      prettyAlert({
        title: 'Description too short',
        message: 'Please write at least 30 characters describing what the job involves.',
        kind: 'warning',
      });
      return;
    }
    // Wage type is OPTIONAL — backend defaults to HOURLY when blank.
    if (wageAmount.trim()) {
      const n = Number(wageAmount);
      if (Number.isNaN(n) || n <= 0) {
        prettyAlert({
          title: 'Bad wage amount',
          message: 'Wage amount must be a positive number, or leave it blank for unpaid roles.',
          kind: 'warning',
        });
        return;
      }
    }
    if (estimatedHoursPerWeek.trim()) {
      const n = Number(estimatedHoursPerWeek);
      if (Number.isNaN(n) || n < 1 || n > 80) {
        prettyAlert({ title: 'Bad hours/week', message: 'Hours per week must be between 1 and 80.', kind: 'warning' });
        return;
      }
    }
    if (estimatedDurationDays.trim()) {
      const n = Number(estimatedDurationDays);
      if (Number.isNaN(n) || n < 1) {
        prettyAlert({ title: 'Bad duration', message: 'Duration must be a positive number of days.', kind: 'warning' });
        return;
      }
    }
    if (currency.trim() && currency.trim().length !== 3) {
      prettyAlert({
        title: 'Bad currency',
        message: 'Currency must be a 3-letter ISO code like EUR, USD, or ALL.',
        kind: 'warning',
      });
      return;
    }

    const startIso = convertDateToApiFormat(startDate);
    if (startIso === undefined) {
      prettyAlert({ title: 'Bad start date', message: 'Start date must be in DD/MM/YYYY format.', kind: 'warning' });
      return;
    }
    const deadlineIso = convertDateToApiFormat(deadline);
    if (deadlineIso === undefined) {
      prettyAlert({
        title: 'Bad deadline',
        message: 'Application deadline must be in DD/MM/YYYY format.',
        kind: 'warning',
      });
      return;
    }

    try {
      setPosting(true);

      const token = await getAccessToken();
      if (!token) {
        prettyAlert({ title: 'Sign in required', message: 'You need to sign in again to post a job.', kind: 'warning' });
        return;
      }

      const skillIds = skills.map((skill) => skill.id);
      const requiredSkillIds = skills
        .filter((skill) => skill.required)
        .map((skill) => skill.id);

      const body = {
        title: title.trim(),
        description: description.trim(),
        requirements: requirements.trim() || null,
        // Old single-line "location" field — kept for backwards compat with
        // older builds. New canonical fields are jobCity / jobCountry /
        // jobAddress just below.
        location: location.trim() || null,
        // Send the structured location fields the user filled in (or the
        // pre-filled-from-business values they didn't touch). Empty strings
        // → backend falls back to the business's profile values.
        jobCity: jobCity.trim() || null,
        jobCountry: jobCountry.trim() || null,
        jobAddress: jobAddress.trim() || null,

        isRemote: workMode === 'Remote' || workMode === 'Hybrid',

        // Wage amount may be empty — send null so the backend sees an
        // unpaid / volunteer listing rather than a coerced 0.
        wageAmount: wageAmount.trim() ? Number(wageAmount) : null,
        // Send null when no wage type is selected — backend defaults
        // to HOURLY. wageType is no longer required.
        wageType: wageType?.trim() ? wageType.toLowerCase() : null,
        currency: currency.trim() ? currency.trim().toUpperCase() : 'EUR',

        estimatedHoursPerWeek: estimatedHoursPerWeek
          ? Number(estimatedHoursPerWeek)
          : null,

        estimatedDurationDays: estimatedDurationDays
          ? Number(estimatedDurationDays)
          : null,

        startDate: startIso,
        deadline: deadlineIso,

        skillIds,
        requiredSkillIds,
      };

      const response = await fetch(`${API_URL}/api/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        // Surface the actual backend error message so the user
        // sees why a post failed instead of a generic "Could not
        // post the job" that hides everything.
        let serverMessage = '';
        try {
          const errorText = await response.text();
          console.log('Post job error:', response.status, errorText);
          // Backend errors come back either as JSON ({"message":"..."}) or
          // as plain text. Try JSON first, fall back to raw text.
          try {
            const parsed = JSON.parse(errorText);
            serverMessage =
              parsed.message || parsed.error || parsed.detail || errorText;
          } catch {
            serverMessage = errorText;
          }
        } catch {
          serverMessage = '';
        }
        await prettyAlert({
          title: 'Could not post the job',
          message: serverMessage || `Server returned status ${response.status}.`,
          kind: 'error',
        });
        return;
      }

      // Push the freshly-created job into the in-memory recent-jobs
      // bus so /business/jobs can render it AT ONCE, regardless of
      // what the upcoming GET /api/jobs/my-jobs returns. This is the
      // belt-and-brace fix for the "popup says posted but the list
      // is empty" bug — it sidesteps any backend / cache / auth
      // timing issue by trusting the POST response we already have.
      try {
        const created = await response.json();
        if (created && created.id) {
          pushRecentJob({
            id: String(created.id),
            title: String(created.title ?? title.trim()),
            status: String(created.status ?? 'OPEN'),
            createdAt: String(created.createdAt ?? new Date().toISOString()),
            applicantCount: 0,
          });
          // Console diagnostic so a dev tab open during the flow can
          // confirm the response payload looks sane.
          console.log('[post-job] Created job, pushed to bus:', created.id, created.title);
        } else {
          console.log('[post-job] POST 2xx but response had no id field:', created);
        }
      } catch (parseErr) {
        console.log('[post-job] Could not parse POST response JSON:', parseErr);
      }

      // Success — AWAIT the modal so navigation happens only after
      // the user dismisses the popup, AND the await also gives the
      // backend a beat to commit the row to the DB before we issue
      // the GET /api/jobs/my-jobs that follows.
      await prettyAlert({
        title: 'Job posted!',
        message: 'Your job is live. You can see it under your jobs.',
        kind: 'success',
      });
      // Pass `fresh=<timestamp>` so the /business/jobs index page
      // triggers a hard refetch even if expo-router decides to reuse
      // the previously-mounted instance (web in particular skips
      // remount when navigating between sibling routes). The index
      // listens to this param via useLocalSearchParams + useEffect
      // and re-runs loadJobs() with a cache-busting query string.
      router.replace({
        pathname: '/business/jobs',
        params: { fresh: String(Date.now()) },
      } as any);
    } catch (error: any) {
      console.log(error);
      await prettyAlert({
        title: 'Could not post the job',
        message: error?.message || 'Network error — please check your connection.',
        kind: 'error',
      });
    } finally {
      setPosting(false);
    }
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        {/* TOP ROW — back button + role chip, matches every profile page. */}
        <View style={styles.topRow}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && { opacity: 0.85 },
            ]}
            onPress={() => router.back()}
          >
            <Ionicons name="chevron-back" size={20} color="#FF0A6C" />
          </Pressable>
          <View style={styles.headerChip}>
            <Ionicons name="briefcase-outline" size={12} color="#FF0A6C" />
            <Text style={styles.headerChipText}>Post a new job</Text>
          </View>
        </View>

        <Text style={styles.title}>Post a new job</Text>
        <Text style={styles.titleSubtitle}>
          Step {step + 1} of {STEP_TITLES.length} — {STEP_TITLES[step]}.
          You can come back to previous steps with Back.
        </Text>

        {/* Progress bar — one segment per step. */}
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

        {/* ── 1. Basic info ── */}
        {step === 0 ? (
        <Section icon="information-circle-outline" title="Basic info">
          <Text style={styles.fieldLabel}>Job Title <Text style={styles.required}>*</Text></Text>
          <Text style={styles.fieldHint}>
            Short and descriptive — what will the worker actually do?
          </Text>
          <TextInput
            style={styles.input}
            placeholderTextColor="#9CA3AF"
            placeholder="e.g. Frontend developer"
            value={title}
            onChangeText={setTitle}
          />

          <Text style={styles.fieldLabel}>Description <Text style={styles.required}>*</Text></Text>
          <Text style={styles.fieldHint}>
            Explain the role, the day-to-day work, and why it's interesting.
            Minimum 30 characters.
          </Text>
          <TextInput
            style={[styles.input, styles.textarea]}
            placeholderTextColor="#9CA3AF"
            placeholder="What the role involves, what you're building, who you are…"
            multiline
            textAlignVertical="top"
            value={description}
            onChangeText={setDescription}
          />

          <Text style={styles.fieldLabel}>Requirements</Text>
          <Text style={styles.fieldHint}>
            Optional. Bullet-list of must-haves — degree, languages, tools.
          </Text>
          <TextInput
            style={[styles.input, styles.textarea]}
            placeholderTextColor="#9CA3AF"
            placeholder="• 2+ years React Native&#10;• Albanian or English"
            multiline
            textAlignVertical="top"
            value={requirements}
            onChangeText={setRequirements}
          />
        </Section>
        ) : null}

        {/* ── 2. Location & work mode ── */}
        {step === 1 ? (
        <Section icon="location-outline" title="Location & work mode">
          <Text style={styles.fieldHint}>
            Pre-filled with your business's address. Edit only if this job
            is somewhere different from the company HQ.
          </Text>

          {/* Country first — CityField needs the cca2 for autocomplete.
              Both fields are themed with `styles.input` so they read as
              the same light-grey input family as every other field on
              the page (was previously a white box that stood out). */}
          <View style={isWeb ? styles.fieldRow : undefined}>
            <View style={styles.fieldHalf}>
              <CountryField
                label="Country"
                value={jobCountry}
                onSelect={(name) => {
                  setJobCountry(name);
                  const prevMeta = COUNTRIES.find((c) => c.name === jobCountry.trim());
                  const nextMeta = COUNTRIES.find((c) => c.name === name);
                  if (prevMeta && nextMeta && prevMeta.cca2 !== nextMeta.cca2) {
                    setJobCity('');
                  }
                }}
                labelStyle={styles.fieldLabel}
                inputStyle={styles.input}
              />
            </View>
            <View style={styles.fieldHalf}>
              {/* No hint — the placeholder inside the input is enough
                  guidance ("Start typing your city…") and the user
                  asked to remove the duplicate "type to search…"
                  copy. */}
              <CityField
                label="City"
                countryCode={
                  COUNTRIES.find((c) => c.name === jobCountry.trim())?.cca2
                }
                value={jobCity}
                onChange={setJobCity}
                labelStyle={styles.fieldLabel}
                inputStyle={styles.input}
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>Address</Text>
          <TextInput
            style={styles.input}
            placeholderTextColor="#9CA3AF"
            placeholder="Street, building, floor"
            value={jobAddress}
            onChangeText={setJobAddress}
          />

          <Text style={styles.fieldLabel}>Work mode</Text>
          <Text style={styles.fieldHint}>
            On-site = at the address above. Remote = anywhere. Hybrid = mix.
          </Text>
          <View style={styles.dropdownWrap}>
            {workModes.map((mode) => (
              <Pressable
                key={mode}
                style={[
                  styles.wageOption,
                  workMode === mode && styles.wageOptionActive,
                ]}
                onPress={() => setWorkMode(mode)}
              >
                <Text
                  style={[
                    styles.wageOptionText,
                    workMode === mode && styles.wageOptionTextActive,
                  ]}
                >
                  {mode}
                </Text>
              </Pressable>
            ))}
          </View>
        </Section>
        ) : null}

        {/* ── 3. Pay ── */}
        {step === 2 ? (
        <Section icon="cash-outline" title="Pay">
          <View style={isWeb ? styles.fieldRow : undefined}>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>Wage amount</Text>
              <Text style={styles.fieldHint}>
                Leave blank for unpaid / volunteer roles.
              </Text>
              <TextInput
                style={styles.input}
                placeholderTextColor="#9CA3AF"
                placeholder="e.g. 12"
                keyboardType="numeric"
                value={wageAmount}
                onChangeText={setWageAmount}
              />
            </View>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>Currency</Text>
              <Text style={styles.fieldHint}>3-letter ISO (EUR, USD, …).</Text>
              <TextInput
                style={styles.input}
                placeholderTextColor="#9CA3AF"
                placeholder="EUR"
                autoCapitalize="characters"
                maxLength={3}
                value={currency}
                onChangeText={setCurrency}
              />
            </View>
          </View>

          {/* Wage type is OPTIONAL — no required asterisk on the label.
              Tapping the currently selected chip clears it, so a user
              who doesn't want to commit to a pay cadence can leave it
              blank. The backend treats null as HOURLY. */}
          <Text style={styles.fieldLabel}>Wage type</Text>
          <View style={styles.dropdownWrap}>
            {wageTypes.map((type) => (
              <Pressable
                key={type}
                style={[
                  styles.wageOption,
                  wageType === type && styles.wageOptionActive,
                ]}
                onPress={() => setWageType(wageType === type ? '' : type)}
              >
                <Text
                  style={[
                    styles.wageOptionText,
                    wageType === type && styles.wageOptionTextActive,
                  ]}
                >
                  {type}
                </Text>
              </Pressable>
            ))}
          </View>
        </Section>
        ) : null}

        {/* ── 4. Timeline ── */}
        {step === 3 ? (
        <Section icon="calendar-outline" title="Timeline">
          <View style={isWeb ? styles.fieldRow : undefined}>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>Hours per week</Text>
              <Text style={styles.fieldHint}>Optional. 1–80.</Text>
              <TextInput
                style={styles.input}
                placeholderTextColor="#9CA3AF"
                placeholder="e.g. 20"
                keyboardType="numeric"
                value={estimatedHoursPerWeek}
                onChangeText={setEstimatedHoursPerWeek}
              />
            </View>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>Duration (days)</Text>
              <Text style={styles.fieldHint}>Optional. Blank = ongoing.</Text>
              <TextInput
                style={styles.input}
                placeholderTextColor="#9CA3AF"
                placeholder="e.g. 30"
                keyboardType="numeric"
                value={estimatedDurationDays}
                onChangeText={setEstimatedDurationDays}
              />
            </View>
          </View>

          <View style={isWeb ? styles.fieldRow : undefined}>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>Start date</Text>
              <Text style={styles.fieldHint}>Optional. DD/MM/YYYY.</Text>
              <MiniCalendarField
                label=""
                placeholder="DD/MM/YYYY"
                value={startDate}
                onChangeText={setStartDate}
              />
            </View>
            <View style={styles.fieldHalf}>
              <Text style={styles.fieldLabel}>Application deadline</Text>
              <Text style={styles.fieldHint}>
                Optional. Listing hides after this date.
              </Text>
              <MiniCalendarField
                label=""
                placeholder="DD/MM/YYYY"
                value={deadline}
                onChangeText={setDeadline}
              />
            </View>
          </View>
        </Section>
        ) : null}

        {/* ── 5. Required skills ── */}
        {step === 4 ? (
        <Section icon="ribbon-outline" title="Required skills">

        <TextInput
          style={styles.input}
          placeholderTextColor="#9CA3AF"
          placeholder="Search skills..."
          value={skillSearch}
          onChangeText={setSkillSearch}
        />

        {loadingSkills && (
          <View style={styles.loadingSkills}>
            <ActivityIndicator color="#FF0A6C" />
            <Text style={styles.loadingText}>Loading skills...</Text>
          </View>
        )}

        {skillSearch.length > 0 && !loadingSkills && (
          <View style={styles.suggestionsBox}>
            {filteredSkills.length === 0 ? (
              <Text style={styles.noSkillText}>No skills found</Text>
            ) : (
              filteredSkills.map((skill) => (
                <Pressable
                  key={skill.id}
                  style={styles.suggestionItem}
                  onPress={() => addSkill(skill)}
                >
                  <Text style={styles.suggestionText}>{skill.name}</Text>
                </Pressable>
              ))
            )}
          </View>
        )}

        <View style={styles.skillsList}>
          {skills.map((skill) => (
            <View key={skill.id} style={styles.skillCard}>
              <View style={styles.skillTag}>
                <Text style={styles.skillTagText}>{skill.name}</Text>
              </View>

              <Pressable
                style={[
                  styles.skillTypeButton,
                  skill.required ? styles.requiredButton : styles.niceButton,
                ]}
                onPress={() => toggleSkillType(skill.id)}
              >
                <Text style={styles.skillTypeText}>
                  {skill.required ? 'Required' : 'Nice-to-have'}
                </Text>
              </Pressable>

              <Pressable
                style={styles.removeButton}
                onPress={() => removeSkill(skill.id)}
              >
                <Text style={styles.removeText}>Remove</Text>
              </Pressable>
            </View>
          ))}
        </View>

          {/* Suggest-a-skill box intentionally NOT shown here. After
              the job is created, the job detail page exposes the same
              flow with a targetJobId so the pending submission is
              tied to *this* job. */}
          <Text style={styles.addSkillHint}>
            Can't find a skill? After you post the job, open it from
            "My jobs" — you'll see a "Suggest a skill" box there that
            attaches the suggestion to this job.
          </Text>
        </Section>

        ) : null}

        {/* Step navigation — Back + Next on intermediate steps, Back +
            Post Job on the last step. Matches the multi-step pattern
            used by the registration pages. */}
        <View style={styles.buttonRow}>
          <Pressable style={styles.cancelButton} onPress={goBack}>
            <Ionicons name="chevron-back" size={14} color="#FF0A6C" />
            <Text style={styles.cancelText}>
              {step === 0 ? 'Cancel' : 'Back'}
            </Text>
          </Pressable>

          {step < STEP_TITLES.length - 1 ? (
            <Pressable style={styles.postButton} onPress={goNext}>
              <Text style={styles.postText}>Next</Text>
              <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
            </Pressable>
          ) : (
            <Pressable
              style={[styles.postButton, posting && styles.disabledButton]}
              onPress={handlePostJob}
              disabled={posting}
            >
              {posting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.postText}>Post Job</Text>
              )}
            </Pressable>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

/** Pink-headed section card used for each grouping in the post-job form. */
function Section({
  icon,
  title,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={15} color="#FF0A6C" />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function MiniCalendarField({
  label,
  placeholder,
  value,
  onChangeText,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date().getMonth());
  const [year, setYear] = useState(String(new Date().getFullYear()));

  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  const selectedYear = Number(year) || new Date().getFullYear();
  const daysInMonth = new Date(selectedYear, month + 1, 0).getDate();
  const days = Array.from({ length: daysInMonth }, (_, index) => index + 1);

  const selectDay = (day: number) => {
    const formattedDay = String(day).padStart(2, '0');
    const formattedMonth = String(month + 1).padStart(2, '0');

    onChangeText(`${formattedDay}/${formattedMonth}/${selectedYear}`);
    setOpen(false);
  };

  return (
    // The post-job step call-site renders its own field label + hint
    // above the picker, so this wrapper is just the input + pop-out
    // calendar. The previous version rendered an empty <Text> with the
    // bold sectionLabel style which left a chunk of vertical space and
    // pushed the two dates away from the rest of the step.
    <View style={{ marginBottom: 8 }}>
      {label ? <Text style={styles.sectionLabel}>{label}</Text> : null}

      <View style={styles.dateInputBox}>
        <TextInput
          style={styles.dateInput}
          placeholder={placeholder}
          placeholderTextColor="#A0A4B0"
          value={value}
          onChangeText={onChangeText}
          keyboardType="numeric"
        />

        <Pressable onPress={() => setOpen(!open)}>
          <Ionicons name="calendar-outline" size={18} color="#FF0A6C" />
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
            {days.map((day) => (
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

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },
  content: {
    padding: isWeb ? 24 : 14,
    paddingBottom: 80,
    alignItems: 'center',
  },
  // The outer "card" is the layout column for the active step. Only one
  // section renders at a time (multi-step pattern from sign-up), so it
  // can claim a wider canvas and feel less cramped on web.
  card: {
    width: '100%',
    maxWidth: 920,
    backgroundColor: 'transparent',
    padding: 0,
    gap: 14,
  },
  // Top row with back button + pink chip — same header as the profile
  // pages so the post-job page reads as part of the family.
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  headerChipText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 11,
  },
  title: {
    fontSize: isWeb ? 26 : 22,
    fontWeight: '900',
    color: '#100525',
    marginTop: 4,
  },
  titleSubtitle: {
    fontSize: 12.5,
    color: '#6B7280',
    fontWeight: '600',
    lineHeight: 17,
    marginBottom: 6,
  },
  // Pink-bordered section card — single step visible at a time, so each
  // section can claim the full canvas width and feel roomy. Pink shadow
  // ties it to the rest of the app's visual language.
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 22 : 14,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingBottom: 12,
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
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  // Pair-row helper — two fields share a row on web. The children read
  // flex:1 so the row stays balanced.
  fieldRow: {
    flexDirection: 'row',
    gap: 10,
  },
  fieldHalf: {
    flex: 1,
    minWidth: 0,
  },
  input: {
    width: '100%',
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: '#100525',
    backgroundColor: '#FAFAFD',
    marginBottom: 10,
    outlineStyle: 'none' as any,
  },
  textarea: {
    minHeight: 90,
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  sectionLabel: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#100525',
    marginTop: 8,
    marginBottom: 8,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#100525',
    marginTop: 6,
    marginBottom: 4,
  },
  fieldHint: {
    fontSize: 11.5,
    color: '#6B7280',
    lineHeight: 16,
    marginTop: -2,
    marginBottom: 6,
  },
  required: {
    color: '#FF0A6C',
    fontWeight: '900',
  },
  helpText: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 17,
    marginTop: -4,
    marginBottom: 10,
  },
  dropdownWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  wageOption: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 15,
    backgroundColor: '#F1F1F6',
  },
  wageOptionActive: {
    backgroundColor: '#FF0A6C',
  },
  wageOptionText: {
    color: '#555',
    fontWeight: '700',
  },
  wageOptionTextActive: {
    color: '#FFFFFF',
  },
  // Same dimensions / colours as `input` above so the date picker reads
  // as just-another-input in the column instead of a separate widget.
  dateInputBox: {
    width: '100%',
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FAFAFD',
    marginBottom: 0,
  },
  dateInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#100525',
  },
  calendarIcon: {
    fontSize: 18,
  },
  miniCalendar: {
    marginTop: -6,
    marginBottom: 14,
    width: isWeb ? 320 : '100%',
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
    backgroundColor: '#FF0A6C',
    borderColor: '#FF0A6C',
  },
  smallMonthText: {
    fontSize: 10,
    fontWeight: '700',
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
    fontWeight: '700',
    color: '#111827',
    // Same light-grey fill as every other input on the form so the
    // year box in the mini-calendar matches the family instead of
    // sitting on a stark white background.
    backgroundColor: '#FAFAFD',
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
    fontWeight: '700',
    color: '#111827',
  },
  skillsTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#100525',
    marginTop: 10,
    marginBottom: 14,
  },
  loadingSkills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  loadingText: {
    color: '#777',
    fontWeight: '700',
  },
  suggestionsBox: {
    borderWidth: 1,
    borderColor: '#E2E2EA',
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    marginBottom: 14,
    overflow: 'hidden',
  },
  suggestionItem: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F4',
  },
  suggestionText: {
    color: '#100525',
    fontWeight: '700',
  },
  noSkillText: {
    padding: 14,
    color: '#777',
  },
  skillsList: {
    gap: 10,
  },
  skillCard: {
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'flex-start',
    gap: 10,
    backgroundColor: '#FAFAFD',
    borderRadius: 16,
    padding: 12,
  },
  skillTag: {
    backgroundColor: '#FFF0F6',
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 20,
  },
  skillTagText: {
    color: '#FF0A6C',
    fontWeight: '800',
  },
  skillTypeButton: {
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 20,
  },
  requiredButton: {
    backgroundColor: '#DFF8E8',
  },
  niceButton: {
    backgroundColor: '#FFF3CD',
  },
  skillTypeText: {
    fontWeight: '800',
    color: '#100525',
  },
  removeButton: {
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 20,
    backgroundColor: '#FFE5E5',
  },
  removeText: {
    color: '#D80000',
    fontWeight: '800',
  },
  addSkillLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#100525',
    marginTop: 16,
    marginBottom: 4,
  },
  addSkillHint: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 17,
    marginBottom: 10,
  },
  addSkillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  addSkillSubmit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FF0A6C',
    height: 52,
    paddingHorizontal: 16,
    borderRadius: 15,
  },
  addSkillSubmitText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
  // Step nav row — Back + Next (or Back + Post Job on the last step).
  // Sits in its own pink-bordered white card so it reads as a distinct
  // toolbar at the bottom of every step.
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FFE9F2',
    padding: 12,
  },
  cancelButton: {
    flex: 1,
    flexBasis: '48%',
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FF0A6C',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  cancelText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 13,
  },
  postButton: {
    flex: 1,
    flexBasis: '48%',
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  // Step progress bar — one segment per step, current step in pink.
  stepBar: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
    marginBottom: 4,
  },
  stepBarSegment: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#FFE4EE',
  },
  stepBarSegmentDone: {
    backgroundColor: '#FF0A6C',
  },
  stepBarLabel: {
    fontSize: 10,
    color: '#9CA3AF',
    fontWeight: '700',
    textAlign: 'center',
  },
  stepBarLabelActive: {
    color: '#FF0A6C',
    fontWeight: '900',
  },
  disabledButton: {
    opacity: 0.7,
  },
  postText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
  },
});