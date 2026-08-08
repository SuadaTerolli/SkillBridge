import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Platform,
    Pressable,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from 'react-native';
import CityField from '@/components/CityField';
import FilterAutocomplete from '@/components/FilterAutocomplete';
import { prettyAlert } from '@/components/PrettyAlert';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';

const API_URL = API_BASE_URL;

type Skill = {
  id: number;
  name: string;
};

type Job = {
  id: string;
  businessId: string;
  businessName: string;
  businessLogoUrl: string | null;
  title: string;
  location: string | null;
  isRemote: boolean;
  wageAmount: number;
  wageType: string;
  currency: string | null;
  deadline: string | null;
  status: string;
  requiredSkills: Skill[];
  niceToHaveSkills: Skill[];
  createdAt: string;
};

export default function JobsScreen() {
  // Narrow-web only — at phone-sized browser widths the three-up
  // filter row leaves each field ~120 px wide so the placeholder text
  // gets clipped. We detect that here and stack the filters
  // vertically below so every field is full-width. Wide web and
  // native mobile are unchanged.
  const { width: viewportWidth } = useWindowDimensions();
  const isNarrowWeb = isWeb && viewportWidth < 900;

  const [jobs, setJobs] = useState<Job[]>([]);
  // Master list of every skill in the database — used as the
  // dropdown options for the Skill filter. Independent of the jobs
  // currently displayed so the user sees the full taxonomy.
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  // The Skills filter is now a multi-select chip picker (same UX as
  // /business/search): the user types in the text input, matching
  // skills appear in a list below the row, and tapping one adds it
  // as a chip. Multiple chips stack — jobs that match ALL chosen
  // skills float to the top. `skillSearch` holds the in-progress text
  // input; `selectedSkillChips` holds the picked skills.
  const [skillSearch, setSkillSearch] = useState('');
  const [selectedSkillChips, setSelectedSkillChips] = useState<Skill[]>([]);
  // filterOpen no longer needed — filters always visible inside the
  // pink filters card, matching the business-search design.
  const [loading, setLoading] = useState(true);
  // Separate flag for the always-visible Refresh button in the header.
  // We don't want the whole list to blank out into a spinner state when
  // the user just wants a fresh fetch — only the small in-button
  // ActivityIndicator should spin.
  const [refreshing, setRefreshing] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  // Set of job IDs the signed-in student has already applied to. We
  // load this in parallel with the jobs list and use it to swap the
  // "Apply" button for an "Applied" badge on each card so the user
  // can see at a glance which roles they've already pitched. Always
  // a Set (never null) so the `applied.has(id)` check is safe before
  // the first fetch resolves.
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');

  const hasAnyFilter =
    !!search.trim() || !!city.trim() || selectedSkillChips.length > 0;
  const clearAllFilters = () => {
    setSearch('');
    setCity('');
    setSkillSearch('');
    setSelectedSkillChips([]);
  };

  // Add / remove a skill chip. `toggleSkillChip` is idempotent — call
  // it with an already-selected skill and it removes the chip.
  const toggleSkillChip = (s: Skill) => {
    setSelectedSkillChips((prev) => {
      const exists = prev.some((p) => p.id === s.id);
      return exists
        ? prev.filter((p) => p.id !== s.id)
        : [...prev, s];
    });
    setSkillSearch('');
  };

  // useFocusEffect so the public jobs list reflects newly-posted jobs
  // every time the student opens the tab — businesses can post at any
  // time and the student shouldn't have to pull-to-refresh to discover
  // them. Same pattern is applied across every listing in the app.
  useFocusEffect(
    useCallback(() => {
      loadPageData();
    }, []),
  );

  // Pull the full skills catalogue once on mount — backing data for
  // the Skill filter dropdown so the user sees every skill in the
  // taxonomy, not just skills attached to a job currently visible.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/skills`);
        if (!res.ok) return;
        const data: Skill[] = await res.json();
        setAllSkills(Array.isArray(data) ? data : []);
      } catch { /* ignore — Skill filter will fall back to job skills only */ }
    })();
  }, []);

  // PENDING job requests sent TO this student. Used to render the
  // gold "Requested from <business>" banner + warm-gold card border
  // on those jobs in the public listing. Keyed by jobId for quick
  // lookup during render.
  const [requestedByJobId, setRequestedByJobId] = useState<
    Record<string, { businessName: string | null; requestId: string }>
  >({});

  const loadIncomingRequests = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) { setRequestedByJobId({}); return; }
      const res = await fetch(`${API_URL}/api/jobs/my-incoming-requests`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) { setRequestedByJobId({}); return; }
      const list: any[] = await res.json();
      const next: Record<string, { businessName: string | null; requestId: string }> = {};
      for (const r of Array.isArray(list) ? list : []) {
        if (String(r.status).toUpperCase() !== 'PENDING') continue;
        if (!r.jobId) continue;
        next[String(r.jobId)] = {
          businessName: r.businessName ?? null,
          requestId: String(r.id),
        };
      }
      setRequestedByJobId(next);
    } catch (err) {
      console.log('loadIncomingRequests:', err);
      setRequestedByJobId({});
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadIncomingRequests();
    }, [loadIncomingRequests]),
  );

  const loadPageData = async (mode: 'initial' | 'refresh' = 'initial') => {
    try {
      // Only the very first paint should put the page into the full
      // spinner state — explicit refreshes keep the list visible while
      // the small in-button indicator spins.
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      setError('');

      // Jobs list AND my-applications run in PARALLEL — together
      // they're the data the page needs to render with the "Applied"
      // badge / hidden Apply button per card. Promise.allSettled so
      // a failed my-applications fetch doesn't blank out the jobs
      // list (signed-out viewers get an empty applied set; the page
      // still renders normally).
      const token = await getAccessToken();
      const authHeaders = token ? { Authorization: `Bearer ${token}` } : undefined;
      const [jobsRes, appsRes] = await Promise.allSettled([
        fetch(`${API_URL}/api/jobs`),
        token
          ? fetch(`${API_URL}/api/jobs/my-applications`, { headers: authHeaders })
          : Promise.resolve(null as any),
      ]);

      if (jobsRes.status !== 'fulfilled' || !jobsRes.value.ok) {
        throw new Error('Failed to load jobs');
      }
      const data: Job[] = await jobsRes.value.json();
      setJobs(data);

      // Build the set of job-ids the student has applied to so
      // JobCard can swap Apply for an "Applied" badge.
      let applied = new Set<string>();
      if (appsRes.status === 'fulfilled' && appsRes.value && appsRes.value.ok) {
        try {
          const rows = await appsRes.value.json();
          if (Array.isArray(rows)) {
            applied = new Set<string>(
              rows.map((r: any) => String(r?.jobId ?? r?.job?.id ?? '')).filter(Boolean),
            );
          }
        } catch { /* leave empty */ }
      }
      setAppliedIds(applied);
    } catch {
      setError('Could not load jobs. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Distinct option lists for the FilterAutocomplete dropdowns.
  // Title options come from the loaded jobs (only titles that are
  // actually posted are useful to surface). Skill options come from the
  // master /api/skills response — the whole taxonomy, not just skills
  // that happen to appear on a currently-listed job.
  const titleOptions = useMemo(() => {
    const out = new Set<string>();
    for (const j of jobs) if (j.title) out.add(j.title);
    return Array.from(out);
  }, [jobs]);
  const skillOptions = useMemo(() => {
    if (allSkills.length > 0) {
      const set = new Set<string>();
      for (const s of allSkills) if (s.name) set.add(s.name);
      return Array.from(set);
    }
    // Fallback when /api/skills isn't reachable: at least surface
    // every skill referenced by any visible job.
    const set = new Set<string>();
    for (const j of jobs) {
      for (const s of j.requiredSkills || []) if (s.name) set.add(s.name);
      for (const s of j.niceToHaveSkills || []) if (s.name) set.add(s.name);
    }
    return Array.from(set);
  }, [allSkills, jobs]);

  // Skill chips → match jobs that have EVERY selected chip on their
  // required-or-nice-to-have list. Matches the business search
  // semantics ("workers with all chosen skills appear first").
  const selectedSkillIds = useMemo(
    () => new Set(selectedSkillChips.map((s) => s.id)),
    [selectedSkillChips],
  );

  // Visible-below-the-input suggestions: every approved skill that
  // matches the typed text and isn't already a chip.
  const skillSuggestions = useMemo(() => {
    if (!allSkills.length) return [];
    const q = skillSearch.trim().toLowerCase();
    return allSkills
      .filter((s) => !selectedSkillIds.has(s.id))
      .filter((s) => !q || s.name.toLowerCase().includes(q))
      .slice(0, 12);
  }, [allSkills, skillSearch, selectedSkillIds]);

  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      const searchText = search.trim().toLowerCase();
      const cityText = city.trim().toLowerCase();

      // Filter 1 is JOB TITLE ONLY — the previous version also matched
      // against business name, which made the title filter feel
      // ambiguous. Business filtering happens on the Businesses tab.
      const matchesSearch =
        !searchText ||
        job.title.toLowerCase().includes(searchText);

      const matchesCity =
        !cityText ||
        (job.location || '').toLowerCase().includes(cityText);

      const jobSkillIds = new Set([
        ...(job.requiredSkills || []).map((s) => s.id),
        ...(job.niceToHaveSkills || []).map((s) => s.id),
      ]);

      // Job must have EVERY selected chip on its skill list. Zero
      // chips selected = no skill filter.
      const matchesSkill =
        selectedSkillChips.length === 0
        || selectedSkillChips.every((s) => jobSkillIds.has(s.id));

      return matchesSearch && matchesCity && matchesSkill;
    });
  }, [jobs, search, city, selectedSkillChips]);

  const applyToJob = async (jobId: string) => {
    setApplyingId(jobId);
    try {
      const token = await getAccessToken();
      if (!token) {
        await prettyAlert({
          title: 'Sign in required',
          message: 'You need to sign in before applying for a job.',
          kind: 'warning',
        });
        router.push('/auth/sign-in');
        return;
      }
      const res = await fetch(`${API_URL}/api/jobs/${jobId}/apply`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = `HTTP ${res.status}`;
        try {
          detail = JSON.parse(text)?.message || detail;
        } catch {
          if (text) detail = text;
        }
        prettyAlert({ title: 'Could not apply', message: detail, kind: 'error' });
        return;
      }
      prettyAlert({
        title: 'Application submitted!',
        message: "You'll get a notification as soon as the business responds.",
        kind: 'success',
      });
    } catch (err: any) {
      prettyAlert({
        title: 'Could not apply',
        message: err?.message || 'Something went wrong.',
        kind: 'error',
      });
    } finally {
      setApplyingId(null);
    }
  };

  const renderContent = () => {
    if (loading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#FF0A6C" />
          <Text style={styles.centerText}>Loading jobs...</Text>
        </View>
      );
    }

    // Empty OR fetch error → one friendly empty state with a quiet
    // "Refresh" link. The wording adapts to whether filters are active
    // (so a real no-results-for-filter case still tells the user to
    // change them, while a truly empty list reads as "nothing here yet").
    if (error || filteredJobs.length === 0) {
      const hasFilters = !!error
        ? false
        // If the underlying list IS non-empty but filteredJobs is empty,
        // the user has filters that aren't matching anything.
        : (jobs?.length ?? 0) > 0;
      return (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>
            {hasFilters ? 'No jobs match your filters' : 'No jobs available yet'}
          </Text>
          <Text style={styles.centerText}>
            {hasFilters
              ? 'Try widening your search or clearing some filters.'
              : 'Businesses post jobs here — check back soon, or refresh.'}
          </Text>
          <Pressable
            style={({ pressed }) => [
              styles.refreshButton,
              pressed && { opacity: 0.85 },
              refreshing && { opacity: 0.7 },
            ]}
            onPress={() => loadPageData('refresh')}
            disabled={refreshing}
            accessibilityRole="button"
            accessibilityLabel="Refresh jobs list"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="refresh" size={16} color="#FFFFFF" />
            )}
            <Text style={styles.refreshButtonText}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Text>
          </Pressable>
        </View>
      );
    }

    // Both platforms now use a plain `.map()` — the parent ScrollView
    // (see the return at the bottom of the component) is the one
    // doing the scrolling, so an inner FlatList here would nest
    // scroll containers and cause the "filter card stays put, only
    // the list moves" symptom the user reported. WEB used the same
    // `.map()` pattern already; mobile is now aligned.
    return (
      <View style={isWeb ? styles.webList : styles.list}>
        {filteredJobs.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            applying={applyingId === job.id}
            applied={appliedIds.has(job.id)}
            requested={requestedByJobId[job.id] ?? null}
            onOpen={() => router.push(`/student/jobs/${job.id}`)}
            onApply={() => applyToJob(job.id)}
          />
        ))}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      {/* One ScrollView wrapping the whole page — same pattern as
          /student/businesses (BusinessScreen) — so the filters card
          scrolls with the job list instead of staying pinned while
          only the list moves. The old layout had the filters in a
          static <View> with the job list in its own FlatList that
          had its own scroll container, which is what produced the
          "filters are stuck, can't scroll past them" feedback. */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.page}>
          <View style={styles.header}>
          {/* No back button on this top-level page on any platform —
              the sidebar (web) and bottom nav (mobile) handle
              navigation, so the arrow was redundant. */}

          {/* HEADER STRIP — same pink-chip pattern as business search so
              both halves of the marketplace read as one family.
              "Refresh" used to sit in the action row of 4 buttons,
              which made it the odd-one-out (the other 3 navigate
              elsewhere). It now lives as a small circular icon-only
              button INSIDE the "Browse jobs" chip row instead — that
              leaves a clean 3-button nav row underneath (My jobs /
              My applications / Received requests). */}
          <View style={styles.headerStrip}>
            <View style={styles.headerTopRow}>
              <View style={styles.headerChipRow}>
                <View style={styles.headerChip}>
                  <Ionicons name="briefcase-outline" size={12} color="#FF0A6C" />
                  <Text style={styles.headerChipText}>Browse jobs</Text>
                </View>
                {/* Compact Refresh — MOBILE ONLY. On web the user
                    asked to drop the manual refresh entirely: the page
                    re-fetches on focus (useFocusEffect → loadPageData),
                    so a desktop user can just click the Jobs tab again
                    and get fresh data. On mobile we keep the small
                    icon-only pill since pull-to-refresh isn't wired up
                    on this screen and tab re-tap isn't as obvious. */}
                {!isWeb ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.chipRefreshBtn,
                      (refreshing || pressed) && { opacity: 0.85 },
                    ]}
                    onPress={() => loadPageData('refresh')}
                    disabled={refreshing}
                    accessibilityLabel="Refresh jobs"
                  >
                    {refreshing ? (
                      <ActivityIndicator size="small" color="#FF0A6C" />
                    ) : (
                      <Ionicons name="refresh" size={14} color="#FF0A6C" />
                    )}
                  </Pressable>
                ) : null}
              </View>
              {/* Three-button nav row — My jobs / My applications /
                  Received requests. Each button takes an equal slice
                  of the row on mobile (flex:1) so they always fit on
                  one line; web gets content-sized pills. */}
              <View style={styles.headerActionsRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.headerRefreshBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={() =>
                    router.push('/student/jobs/my-jobs' as any)
                  }
                >
                  <Ionicons
                    name="briefcase-outline"
                    size={14}
                    color="#FF0A6C"
                  />
                  <Text style={styles.headerRefreshText}>My jobs</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.headerRefreshBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={() =>
                    router.push('/student/jobs/applications' as any)
                  }
                >
                  <Ionicons
                    name="document-text-outline"
                    size={14}
                    color="#FF0A6C"
                  />
                  <Text style={styles.headerRefreshText}>My applications</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.headerRefreshBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={() =>
                    router.push('/student/jobs/requests' as any)
                  }
                >
                  <Ionicons
                    name="mail-unread-outline"
                    size={14}
                    color="#FF0A6C"
                  />
                  <Text style={styles.headerRefreshText}>Received requests</Text>
                </Pressable>
              </View>
            </View>
            <Text style={styles.title}>Find your next opportunity</Text>
            <Text style={styles.subtitle}>
              Filter by title, city or skill — apply with one tap once you
              find a match.
            </Text>
          </View>

          {/* Pink hint banner — mirrors the one on the businesses
              page so the cross-search action (tap Home → switch to
              the other half of the marketplace) is always in view. */}
          <View style={styles.homeHint}>
            <Ionicons
              name="information-circle-outline"
              size={14}
              color="#FF0A6C"
            />
            <Text style={styles.homeHintText}>
              Tap <Text style={styles.homeHintBold}>Home</Text> to search
              for <Text style={styles.homeHintBold}>businesses</Text>.
            </Text>
          </View>

          {/* FILTERS CARD — uniform pink-accented card holding all three
              filter rows, with a "Clear all" pill on the right when any
              filter is set. Always-visible (no toggle) so the user
              never has to hunt for the controls. */}
          <View style={styles.filtersCard}>
            <View style={styles.filtersHeader}>
              <View style={styles.filtersHeaderLeft}>
                <View style={styles.filtersIconBox}>
                  <Ionicons name="options-outline" size={15} color="#FF0A6C" />
                </View>
                <Text style={styles.filtersHeaderText}>Filters</Text>
              </View>
              {hasAnyFilter ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.clearButton,
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={clearAllFilters}
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={12}
                    color="#FF0A6C"
                  />
                  <Text style={styles.clearButtonText}>Clear all</Text>
                </Pressable>
              ) : null}
            </View>

            {/* All three filter fields share one row on web. Filter 1
                (Job title) is DB-backed via FilterAutocomplete — every
                title currently posted shows on focus and narrows as the
                user types. Filter 2 (City) is Google-Places powered via
                CityField in "anywhere" mode. Filter 3 (Skill) is
                DB-backed against the master /api/skills catalogue. */}
            <View
              style={[
                styles.filterRow,
                !isWeb && styles.filterRowStacked,
                // Narrow-web override: stack the 3 filters vertically
                // so each input takes the full container width and its
                // placeholder text fits without clipping.
                isNarrowWeb && styles.filterRowStackedSmallWeb,
              ]}
            >
              <View
                style={[
                  styles.filterField,
                  isWeb && { flex: 1 },
                  isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
                ]}
              >
                <FilterAutocomplete
                  label="Job title"
                  placeholder="Start typing or pick from the list"
                  icon="briefcase-outline"
                  value={search}
                  onChange={setSearch}
                  items={titleOptions}
                  /* Use the SAME pill chrome as the other 2
                     filters on this row (City + Skill) so all
                     three are the same height + radius + font.
                     Before this override the Job-title pill was
                     taller than its siblings (height 46 vs 44/38)
                     which is what the user reported as "Job
                     title is bigger". */
                  inputBoxStyle={styles.inputBox}
                  inputStyle={styles.input}
                />
              </View>

              <View
                style={[
                  styles.filterField,
                  isWeb && { flex: 1 },
                  isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
                ]}
              >
                <Text style={styles.filterLabel}>City</Text>
                <CityField
                  label=""
                  allowAnywhere
                  value={city}
                  onChange={setCity}
                  placeholder="Start typing a city…"
                  inputStyle={styles.cityInputOverride}
                />
              </View>

              <View
                style={[
                  styles.filterField,
                  isWeb && { flex: 1 },
                  isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
                ]}
              >
                {/* Skills filter — multi-select chip picker, exact same
                    UX as /business/search. Type into the input,
                    matching skills render in a list BELOW the row,
                    tapping one adds it as a pink chip. Multiple chips
                    stack; the job list shows only jobs that have
                    EVERY chosen skill. */}
                <Text style={styles.filterLabel}>Skill</Text>
                <View style={styles.inputBox}>
                  <Ionicons name="ribbon-outline" size={15} color={'#FF0A6C'} />
                  <TextInput
                    style={styles.input}
                    placeholder="Search skills…"
                    placeholderTextColor="#9CA3AF"
                    value={skillSearch}
                    onChangeText={setSkillSearch}
                  />
                </View>
              </View>
            </View>

            {/* Selected skill chips + matching-skills suggestion list,
                rendered FULL-WIDTH below the filter row so the user
                can stack multiple chips without the row resizing. */}
            <View style={styles.skillExtras}>
              {selectedSkillChips.length > 0 ? (
                <View style={styles.skillChipsRow}>
                  {selectedSkillChips.map((s) => (
                    <Pressable
                      key={s.id}
                      style={({ pressed }) => [
                        styles.skillChip,
                        pressed && { opacity: 0.88 },
                      ]}
                      onPress={() => toggleSkillChip(s)}
                    >
                      <Text style={styles.skillChipText}>{s.name}</Text>
                      <Ionicons name="close" size={12} color="#FFFFFF" />
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {skillSearch.trim().length > 0 && skillSuggestions.length > 0 ? (
                <View style={styles.skillSuggestionsBox}>
                  {skillSuggestions.map((s) => (
                    <Pressable
                      key={s.id}
                      style={({ pressed }) => [
                        styles.skillSuggestionRow,
                        pressed && { backgroundColor: '#FFF0F6' },
                      ]}
                      onPress={() => toggleSkillChip(s)}
                    >
                      <Ionicons name="add-circle-outline" size={14} color="#FF0A6C" />
                      <Text style={styles.skillSuggestionText}>{s.name}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : skillSearch.trim().length > 0 ? (
                <Text style={styles.skillSuggestionEmpty}>
                  No matching skills found.
                </Text>
              ) : (
                <Text style={styles.skillSuggestionHint}>
                  Type to add skill filters. Jobs that match every chosen
                  skill come first.
                </Text>
              )}
            </View>
          </View>
        </View>

          {renderContent()}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/* SuggestionList helper retired — every filter now uses FilterAutocomplete
   (DB-backed dropdown that shows every option on focus and narrows as the
   user types) or CityField in "anywhere" mode (Google Places suggestions
   without a country picker). */

function JobCard({
  job,
  applying,
  applied,
  requested,
  onOpen,
  onApply,
}: {
  job: Job;
  applying: boolean;
  /** True when the signed-in student has already applied to this
   *  job. When true the card swaps the pink Apply pill for a green
   *  "Applied" badge so the student can see at a glance they've
   *  already pitched without scanning the My applications page. */
  applied: boolean;
  requested: { businessName: string | null; requestId: string } | null;
  onOpen: () => void;
  onApply: () => void;
}) {
  return (
    <Pressable
      style={[
        styles.card,
        requested && styles.cardRequested,
        applied && !requested && styles.cardApplied,
      ]}
      onPress={onOpen}
    >
      {/* GOLD "Requested from <business>" banner at the top of the
          card when this student has a PENDING invite for this job. */}
      {requested ? (
        <View style={styles.requestedTopRow}>
          <Ionicons name="mail-open" size={12} color="#7A4A00" />
          <Text style={styles.requestedTopText}>
            Requested from{' '}
            <Text style={styles.requestedTopStrong}>
              {requested.businessName || job.businessName || 'a business'}
            </Text>
          </Text>
        </View>
      ) : applied ? (
        // GREEN "Applied" banner at the top of the card. Same slot
        // as the gold "Requested" banner above so the layout stays
        // consistent across all three states (default / requested /
        // applied). When this banner is present, the Apply button
        // at the bottom is hidden (see the bottomRow branch below).
        <View style={styles.appliedTopRow}>
          <Ionicons name="checkmark-circle" size={12} color="#066836" />
          <Text style={styles.appliedTopText}>
            Applied — waiting on the business's reply.
          </Text>
        </View>
      ) : null}

      <View style={styles.cardTop}>
        {job.businessLogoUrl ? (
          <Image source={{ uri: job.businessLogoUrl }} style={styles.logo} />
        ) : (
          <View style={styles.logoPlaceholder}>
            <Text style={styles.logoLetter}>
              {job.businessName?.charAt(0)?.toUpperCase()}
            </Text>
          </View>
        )}

        <View style={styles.cardTitleArea}>
          <Text style={styles.jobTitle}>{job.title}</Text>
          <Text style={styles.businessName}>{job.businessName}</Text>
        </View>
      </View>

      <View style={styles.locationRow}>
        <Ionicons name="location-outline" size={12} color="#6B7280" />

        {job.isRemote ? (
          <View style={styles.remoteBadge}>
            <Text style={styles.remoteText}>Remote</Text>
          </View>
        ) : (
          <Text style={styles.locationText}>
            {job.location || 'No location'}
          </Text>
        )}
      </View>

      <Text style={styles.wageText}>
        {formatCurrency(job.currency)} {job.wageAmount} /{' '}
        {formatWageType(job.wageType)}
      </Text>

      <View style={styles.bottomRow}>
        <View style={styles.deadlineRow}>
          <Ionicons name="calendar-outline" size={12} color="#6B7280" />
          <Text style={styles.deadlineText}>
            Apply by {formatDate(job.deadline)}
          </Text>
        </View>

        {requested ? (
          // For a requested job we route the user into the detail page
          // instead of firing Apply — the detail page handles the
          // Accept/Decline request flow (gold banner + two pills).
          <Pressable
            style={styles.acceptRequestButton}
            onPress={(e) => {
              e.stopPropagation();
              onOpen();
            }}
          >
            <Ionicons name="checkmark" size={12} color="#FFFFFF" />
            <Text style={styles.applyText}>Accept request</Text>
          </Pressable>
        ) : applied ? (
          // Already applied — bottom action slot is empty. The green
          // banner at the TOP of the card communicates the state;
          // there's no button to render here because there's nothing
          // useful for the student to do (the whole card is still
          // tappable and routes to the detail page where they can
          // withdraw if they want).
          null
        ) : (
          <Pressable
            style={styles.applyButton}
            onPress={(e) => {
              e.stopPropagation();
              onApply();
            }}
            disabled={applying}
          >
            <Text style={styles.applyText}>
              {applying ? 'Opening...' : 'Apply'}
            </Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

function formatCurrency(currency: string | null) {
  if (!currency || currency === 'EUR') return '€';
  if (currency === 'USD') return '$';
  return currency;
}

function formatWageType(type: string) {
  if (!type) return '';
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

function formatDate(date: string | null) {
  if (!date) return 'No deadline';

  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFF7FB',
  },

  // ScrollView contentContainerStyle. flexGrow:1 lets short content
  // (e.g. the empty / loading state) still fill the viewport, while
  // `paddingBottom` keeps the last job card from being trapped under
  // the bottom nav on mobile.
  scroll: {
    flexGrow: 1,
    paddingBottom: 120,
  },

  page: {
    // `flex: 1` here used to fight the ScrollView's normal content
    // sizing on native and was the reason only the inner FlatList
    // scrolled while the filters card stayed pinned. We now want the
    // page View to grow with its content so the whole thing scrolls.
    width: '100%',
    // Was capped at 900 — the user wanted the page to occupy the full
    // available width like a normal listing screen rather than sitting
    // in a narrow centered column.
    maxWidth: isWeb ? 1280 : undefined,
    alignSelf: 'center',
    paddingHorizontal: isWeb ? 32 : 14,
    paddingTop: 10,
  },

  // Chip + Refresh row at the very top of the header. Refresh sits
  // INSIDE this row (not down in the navigation pills) so the page
  // opens with three balanced 3 nav buttons below the title. The
  // chip is anchored to the LEFT and Refresh is anchored to the
  // RIGHT via `justifyContent: 'space-between'` — that puts them on
  // opposite ends of the row, which is what the user asked for
  // ("put refresh on the other side, next end").
  headerChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: isWeb ? 12 : 8,
    paddingVertical: isWeb ? 6 : 5,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  chipRefreshText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 11,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },

  header: {
    marginBottom: 12,
    gap: 12,
  },

  backButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFE9F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },

  /* Header strip — mirrors business/search.tsx so the two halves of the
     marketplace feel like one family. */
  headerStrip: { gap: 8 },
  // Row containing the "Browse jobs" chip on the left and the Refresh
  // button on the right. Lets both sit on a single visual baseline at
  // the top of the page without inflating the existing layout rhythm.
  // Header top row — chip on the left, actions on the right. On
  // mobile we drop to a column so the actions get their own row
  // below the chip instead of squeezing in next to it (the user
  // asked specifically not to share the "Browse jobs" chip row on
  // mobile). Web keeps the side-by-side layout.
  headerTopRow: {
    flexDirection: isWeb ? 'row' : 'column',
    alignItems: isWeb ? 'center' : 'stretch',
    justifyContent: 'space-between',
    gap: 8,
  },
  // The Pressables row — separate styling per platform so neither
  // platform's needs distort the other.
  // WEB: content-sized pills sitting side-by-side in a single
  //   horizontal line next to the Browse-jobs chip. nowrap so the
  //   buttons NEVER stack vertically (the previous wrap rule was
  //   producing the "buttons on top of each other" report on a
  //   constrained-width column).
  // MOBILE: full-width row that gives each pill an equal slice
  //   (flex:1) and never wraps, so all three labels stay on one
  //   line under the chip.
  headerActionsRow: {
    flexDirection: 'row',
    gap: isWeb ? 10 : 6,
    flexWrap: 'nowrap',
  },
  // WEB: roomy pills sized to their label content — fontSize 12,
  // generous horizontal padding so the "My applications" /
  // "My requests" / "Refresh" labels read clearly.
  // MOBILE: flex:1 per pill, tighter padding + smaller font so all
  // three fit a phone screen.
  headerRefreshBtn: {
    flex: isWeb ? undefined : 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: isWeb ? 14 : 6,
    paddingVertical: isWeb ? 8 : 7,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  headerRefreshText: {
    color: '#FF0A6C',
    fontWeight: '900',
    // Mobile size dropped further (9.5 → 8.5) so the longest label
    // ("Received requests") fits comfortably inside its pill on a
    // typical phone width without truncating. Web size kept at 12 —
    // plenty of horizontal room there.
    fontSize: isWeb ? 12 : 8.5,
    letterSpacing: 0.1,
    textTransform: 'uppercase',
    textAlign: 'center',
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
  headerChipText: { color: '#FF0A6C', fontWeight: '900', fontSize: 11 },

  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: '#100525',
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 19,
    fontWeight: '600',
  },

  /* Pink hint banner styles — match BusinessScreen.homeHint exactly
     so the cross-search hint reads as one component family. */
  homeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 12,
  },
  homeHintText: {
    flex: 1,
    color: '#100525',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  homeHintBold: {
    color: '#FF0A6C',
    fontWeight: '900',
  },

  /* Filters card — same shape as business/search's filtersCard so the
     two screens read as a pair. */
  filtersCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 18 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    gap: 12,
  },
  filtersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F6',
  },
  filtersHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filtersIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtersHeaderText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },
  clearButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
  },
  clearButtonText: { color: '#FF0A6C', fontSize: 11, fontWeight: '900' },

  filterRow: {
    flexDirection: 'row',
    gap: isWeb ? 10 : 6,
  },
  // Mobile no longer stacks the 3 filter fields vertically — the
  // user wants them on one row. `filterRowStacked` is kept as an
  // opt-in alias for any caller that explicitly wants the stacked
  // layout, but the JSX in this file now passes it through to a
  // no-op so the row stays horizontal on mobile too.
  filterRowStacked: { flexDirection: 'row' },
  // Narrow-web only — applied on top of filterRow when the viewport
  // is < 900 px so the 3 filters stack vertically (each one full
  // width). Wide web and native keep the row layout above untouched.
  filterRowStackedSmallWeb: {
    flexDirection: 'column',
    gap: 10,
  },
  // Equal-share flex on mobile so the 3 fields split the row evenly
  // without one clobbering the others. minWidth:0 lets each field
  // shrink past its content min-width so long placeholders/values
  // (e.g. "Start typing or pick from the list") don't push the
  // siblings off-screen.
  filterField: { gap: 4, flex: isWeb ? undefined : 1, minWidth: 0 },
  // Narrow-web companion to filterRowStackedSmallWeb — cancels the
  // `flex: 1` we set for wide web so each stacked field stretches to
  // 100% of the parent instead of collapsing.
  filterFieldFullWidthSmallWeb: {
    flex: undefined as any,
    width: '100%',
    alignSelf: 'stretch',
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginLeft: 2,
  },
  // Pink-contour filter input — matches the rest of the app's filter
  // strips so every search/filter row reads as a branded surface.
  // Mobile tightens padding + height so the 3 fields share one row
  // cleanly on a typical phone width.
  inputBox: {
    height: isWeb ? 44 : 38,
    paddingHorizontal: isWeb ? 12 : 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: isWeb ? 8 : 4,
  },
  input: {
    flex: 1,
    fontSize: isWeb ? 13 : 11,
    color: '#100525',
    fontWeight: '700',
    outlineStyle: 'none' as any,
  },

  // CityField input style override — exact match with the
  // `inputBox` pill used by the other two filters in this row so
  // all three read as a single row of identical pills (was 46 px
  // tall with 14 px radius, which made the city input sit taller
  // than its siblings and ruined the alignment).
  cityInputOverride: {
    height: isWeb ? 44 : 38,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    paddingHorizontal: isWeb ? 12 : 8,
    fontSize: isWeb ? 13 : 11,
    color: '#100525',
  },

  // ── Skill chip picker (mirrors the business-search layout) ──
  // The chips + the suggestion list both live below the filter row
  // so they can wrap freely without resizing the row above. Pink
  // chips with × close buttons, light-grey suggestion list with
  // add-circle icons.
  skillExtras: { marginTop: 8, gap: 8 },
  skillChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  skillChipText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '900',
  },
  skillSuggestionsBox: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  skillSuggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  skillSuggestionText: {
    flex: 1,
    color: '#100525',
    fontSize: 13,
    fontWeight: '700',
  },
  skillSuggestionEmpty: {
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
  },
  skillSuggestionHint: {
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
    lineHeight: 17,
  },

  list: {
    paddingBottom: 90,
    gap: 10,
  },

  webList: {
    paddingBottom: 90,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    // 48% + 48% + 14px gap can overflow on narrow web — drop slightly and let
    // flex grow fill any remaining row space evenly.
    width: isWeb ? '47%' : '100%',
    flexGrow: isWeb ? 1 : undefined,
    minWidth: isWeb ? 260 : undefined,
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },

  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },

  logo: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 9,
  },

  logoPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },

  logoLetter: {
    color: '#FF0A6C',
    fontWeight: '700',
    fontSize: 13,
  },

  cardTitleArea: {
    flex: 1,
  },

  jobTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#100525',
    marginBottom: 3,
  },

  businessName: {
    fontSize: 10.5,
    color: '#4B5563',
  },

  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 7,
  },

  locationText: {
    fontSize: 10.5,
    color: '#4B5563',
  },

  // Was green — re-tinted to match the pink brand. Keeps the badge as a
  // visual "Remote" tag without breaking the palette.
  remoteBadge: {
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FFD8E7',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },

  remoteText: {
    fontSize: 9.5,
    color: '#FF0A6C',
    fontWeight: '900',
  },

  wageText: {
    fontSize: 11.5,
    color: '#FF0A6C',
    fontWeight: '700',
    marginBottom: 9,
  },

  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },

  deadlineText: {
    fontSize: 9.5,
    color: '#6B7280',
  },

  applyButton: {
    backgroundColor: '#FF0A6C',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },

  applyText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },

  // Green "Applied" pill — same shape as applyButton so the row
  // layout doesn't reflow when a job flips from pre-apply to
  // post-apply. Green (not pink) so it reads instantly as a
  // success state, not as a button awaiting another tap.
  appliedBadge: {
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },

  // Gold-tinted card variant when this student has a PENDING request
  // for the job. Stands out in the list so the user spots invites at
  // a glance, with a top strip reading "Requested from <business>".
  cardRequested: {
    backgroundColor: '#FFF6D9',
    borderColor: '#E0B344',
    borderWidth: 1.5,
    shadowColor: '#C28A20',
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  // Soft-green wash for cards the student has already applied to.
  // Mirrors the gold treatment for requested jobs so all three card
  // states (default / requested / applied) read as distinct surfaces.
  cardApplied: {
    backgroundColor: '#EAFBF1',
    borderColor: '#7AC59B',
    borderWidth: 1.5,
    shadowColor: '#16A34A',
    shadowOpacity: 0.12,
    shadowRadius: 10,
  },
  // Green "Applied" banner at the top of the card. Same shape as
  // requestedTopRow above so the layout stays consistent.
  appliedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#C9F2D9',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#7AC59B',
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  appliedTopText: {
    color: '#066836',
    fontWeight: '900',
    fontSize: 11,
  },
  requestedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFE9A8',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E0B344',
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  requestedTopText: {
    color: '#7A4A00',
    fontWeight: '900',
    fontSize: 11,
  },
  requestedTopStrong: { color: '#5A3700', fontWeight: '900' },
  // Gold-accent CTA: solid gold with brown text — visually distinct
  // from the standard pink Apply pill.
  acceptRequestButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E0B344',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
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

  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#100525',
  },

  // Quiet underlined link in place of a heavy pink "Retry" button.
  refreshLink: {
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  refreshLinkText: {
    color: '#FF0A6C',
    fontWeight: '900',
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  // Replacement for the old text-link Refresh — a proper pink pill
  // with an icon so the user can SEE it's a button and tap it
  // without thinking. Sized larger than typical inline links so it
  // works on a phone with a thumb.
  refreshButton: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    shadowColor: '#FF0A6C',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  refreshButtonText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13.5,
    letterSpacing: 0.3,
  },
});