import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from 'react-native';
import CityField from '@/components/CityField';
import FilterAutocomplete from '@/components/FilterAutocomplete';
import { API_BASE_URL, getAccessToken } from '@/lib/api';

const isWeb = Platform.OS === 'web';
const API_URL = API_BASE_URL;

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';
const TEXT_DARK = '#100525';
const TEXT_MUTED = '#6B7280';

// Cap for the unfiltered "all workers" listing. Was 24 — the user asked
// for "no limits" so this is now effectively non-limiting (a school
// project database isn't going to hit 1000 accounts). The cap remains as
// a safety net to avoid rendering tens of thousands of cards if the
// backend ever serves a very large list.
// Cap on the suggested-workers section so a large database doesn't
// dump every user onto the page. 50 is enough to be useful without
// being overwhelming; the user can always narrow with filters.
const MAX_SUGGESTIONS = 50;

type Skill = {
  id: number;
  name: string;
};

type Person = {
  id: string;
  userType: 'STUDENT' | 'OTHER_USER';
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  city: string;
  degreeLevel?: string | null;
  occupation?: string | null;
  averageStars: number | null;
  skills: Skill[];
  previouslyWorked?: boolean;
};

/**
 * Business-side search. One pink-tinted card holds all filters (name, city,
 * skills) so the UX is uniform — every filter behaves the same way and no
 * filter is hidden behind a separate toggle. Results split into "Previously
 * worked with" + "All results" cards. Each user card opens the detail page
 * via /business/search/[id].
 */
export default function BusinessSearchScreen() {
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  // Narrow-web only — phone-sized browser windows are tighter than the
  // wide-web threshold above. We stack the 3 filter fields vertically
  // there so the last field stops overflowing the filters card and
  // every input gets the full container width (long placeholders fit).
  // Wide web and native mobile are unchanged.
  const isNarrowWeb = isWeb && width < 900;

  const [searchName, setSearchName] = useState('');
  const [city, setCity] = useState('');

  // Chip-pill filters layered on top of the text filters above. Each
  // is multi-select-style and ANDs with the others — "Worked with" +
  // "Student" returns only students this business has hired before.
  //   • workedWithOnly → only previouslyWorked = true
  //   • showStudents / showOther → if BOTH on, no role filter; if
  //     ONLY ONE on, restrict the list to that role.
  const [workedWithOnly, setWorkedWithOnly] = useState(false);
  const [showStudents, setShowStudents] = useState(true);
  const [showOther, setShowOther] = useState(true);

  const [skillSearch, setSkillSearch] = useState('');
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<Skill[]>([]);

  const [people, setPeople] = useState<Person[]>([]);
  const [previouslyWorked, setPreviouslyWorked] = useState<Person[]>([]);

  const [loading, setLoading] = useState(false);
  const [loadingSkills, setLoadingSkills] = useState(false);

  useEffect(() => {
    fetchSkills();
    fetchPreviouslyWorked();
  }, []);

  useEffect(() => {
    const delay = setTimeout(() => searchPeople(), 400);
    return () => clearTimeout(delay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchName, city, selectedSkills]);

  const fetchSkills = async () => {
    try {
      setLoadingSkills(true);
      const response = await fetch(`${API_URL}/api/skills`);
      if (!response.ok) throw new Error('Failed to fetch skills');
      setAllSkills(await response.json());
    } catch (error) {
      console.log('Skills error:', error);
    } finally {
      setLoadingSkills(false);
    }
  };

  const fetchPreviouslyWorked = async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const response = await fetch(`${API_URL}/api/users/previously-worked`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        setPreviouslyWorked([]);
        return;
      }
      setPreviouslyWorked(await response.json());
    } catch (error) {
      console.log('Previously worked error:', error);
      setPreviouslyWorked([]);
    }
  };

  const searchPeople = async () => {
    try {
      setLoading(true);
      const skillIds = selectedSkills.map((s) => s.id).join(',');
      const query = new URLSearchParams();
      if (searchName.trim()) query.append('name', searchName.trim());
      if (city.trim()) query.append('city', city.trim());
      if (skillIds) query.append('skillIds', skillIds);

      const token = await getAccessToken();
      if (!token) {
        setPeople([]);
        return;
      }
      const response = await fetch(
        `${API_URL}/api/users/search?${query.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok) {
        setPeople([]);
        return;
      }
      const data = await response.json();
      const sortedData = data.sort((a: Person, b: Person) => {
        if (a.previouslyWorked && !b.previouslyWorked) return -1;
        if (!a.previouslyWorked && b.previouslyWorked) return 1;
        return 0;
      });
      setPeople(sortedData);
    } catch (error) {
      console.log('Search people error:', error);
      setPeople([]);
    } finally {
      setLoading(false);
    }
  };

  const filteredSkills = allSkills.filter(
    (skill) =>
      skill.name.toLowerCase().includes(skillSearch.toLowerCase()) &&
      !selectedSkills.some((selected) => selected.id === skill.id),
  );

  // DB-backed dropdown options for the Name filter — every distinct
  // "FirstName LastName" combination returned by the search endpoint.
  // The initial mount runs the search with no filters, so this list
  // starts populated with the whole catalogue.
  const nameOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of people) {
      const full = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();
      if (full) set.add(full);
    }
    for (const p of previouslyWorked) {
      const full = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();
      if (full) set.add(full);
    }
    return Array.from(set);
  }, [people, previouslyWorked]);

  const toggleSkill = (skill: Skill) => {
    const exists = selectedSkills.some((item) => item.id === skill.id);
    if (exists) {
      setSelectedSkills(selectedSkills.filter((item) => item.id !== skill.id));
    } else {
      setSelectedSkills([...selectedSkills, skill]);
    }
  };

  const clearAllFilters = () => {
    setSearchName('');
    setCity('');
    setSelectedSkills([]);
    setSkillSearch('');
    setWorkedWithOnly(false);
    setShowStudents(true);
    setShowOther(true);
  };

  // `hasAnyFilter` covers the text filters that drive the backend
  // query. Chip filters don't count — they refine an already-fetched
  // list client-side.
  const hasAnyFilter =
    !!searchName.trim() || !!city.trim() || selectedSkills.length > 0;

  // The chip pills + the existing previouslyWorked flag combine to
  // refine the list client-side, AFTER the backend has matched on
  // name/city/skills. Score each candidate so the most-relevant
  // worker floats to the top of the Suggested workers section:
  //   +5 previously worked with this business
  //   +2 per matching selected skill
  //   +1 city matches the business's city filter (no city filter → 0)
  //   +1 if average rating ≥ 4
  // Tie-break alphabetical by first name.
  const businessCityLower = city.trim().toLowerCase();
  const scoredSuggestions = useMemo(() => {
    const cityFilterActive = businessCityLower.length > 0;
    const selectedSkillIds = new Set(selectedSkills.map((s) => s.id));

    return people
      // Chip filters: workedWithOnly → previouslyWorked must be true.
      .filter((p) => !workedWithOnly || p.previouslyWorked)
      // Role chips: if both Student + Other user are off, return nothing.
      // If both are on (default), no filtering. If just one is on,
      // restrict to that role.
      .filter((p) => {
        if (!showStudents && !showOther) return false;
        if (showStudents && showOther) return true;
        return showStudents
          ? p.userType === 'STUDENT'
          : p.userType === 'OTHER_USER';
      })
      .map((p) => {
        let score = 0;
        if (p.previouslyWorked) score += 5;
        const skillIds = new Set((p.skills || []).map((s) => s.id));
        for (const id of selectedSkillIds) if (skillIds.has(id)) score += 2;
        if (cityFilterActive
            && (p.city || '').toLowerCase().includes(businessCityLower)) {
          score += 1;
        }
        if (p.averageStars != null && p.averageStars >= 4) score += 1;
        return { person: p, score };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const an = (a.person.firstName ?? '').toLowerCase();
        const bn = (b.person.firstName ?? '').toLowerCase();
        return an.localeCompare(bn);
      })
      .slice(0, MAX_SUGGESTIONS)
      .map((s) => s.person);
  }, [
    people,
    workedWithOnly,
    showStudents,
    showOther,
    selectedSkills,
    businessCityLower,
  ]);

  // Separate worked-with list (everyone past hires, ignoring role
  // chip filters so it always shows even if the chips would hide
  // the row in the Suggested section).
  const workedWithList = useMemo(
    () => previouslyWorked,
    [previouslyWorked],
  );

  const openProfile = (person: Person) => {
    // Pass the user type as a query-string param so the detail screen
    // can fetch the right public endpoint (/api/students/:id/public vs
    // /api/other-users/:id/public). The previous params-object form was
    // not always picked up by useLocalSearchParams on web.
    const type = person.userType === 'STUDENT' ? 'student' : 'other_user';
    router.push(`/business/search/${person.id}?type=${type}` as any);
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.pageInner}>
        {/* HEADER STRIP */}
        <View style={styles.headerStrip}>
          <View style={styles.headerChip}>
            <Ionicons name="search-outline" size={12} color={PINK} />
            <Text style={styles.headerChipText}>Find people</Text>
          </View>
          <Text style={styles.title}>Search students &amp; skilled users</Text>
          <Text style={styles.subtitle}>
            Filter by name, city and skills — workers you've previously hired
            float to the top of the results.
          </Text>
        </View>

        {/* FILTERS CARD — one uniform card, three filter rows, with a
            "Clear all" pill on the right when any filter is set. */}
        <View style={styles.filtersCard}>
          <View style={styles.filtersHeader}>
            <View style={styles.filtersHeaderLeft}>
              <View style={styles.filtersIconBox}>
                <Ionicons name="options-outline" size={15} color={PINK} />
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
                <Ionicons name="close-circle-outline" size={12} color={PINK} />
                <Text style={styles.clearButtonText}>Clear all</Text>
              </Pressable>
            ) : null}
          </View>

          {/* All three filter fields share one row on web. Name uses a
              DB-backed FilterAutocomplete (every worker in the
              database — narrows as the user types). City uses CityField
              in "anywhere" mode for Google Places suggestions. Skills
              uses the DB-backed FilterAutocomplete against the master
              /api/skills catalogue; picking a suggestion adds a chip
              to `selectedSkills` so the user can stack multiple. */}
          <View
            style={[
              styles.filterRow,
              !wide && styles.filterRowStacked,
              // Narrow-web override: stack the 3 filter fields
              // vertically so the last one (Skills) stops overflowing
              // the filters card on a phone-sized browser window.
              isNarrowWeb && styles.filterRowStackedSmallWeb,
            ]}
          >
            <View
              style={[
                styles.filterField,
                wide && { flex: 1 },
                isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
              ]}
            >
              <FilterAutocomplete
                label="Name"
                placeholder="Start typing or pick from the list"
                icon="person-outline"
                value={searchName}
                onChange={setSearchName}
                items={nameOptions}
                /* Match the City + Skills pills on this same row —
                   the FilterAutocomplete default chrome (height 46,
                   radius 14, font 13.5) was taller than the two
                   sibling fields, which the user reported as the
                   "Name field is bigger than the other two". */
                inputBoxStyle={styles.inputBox}
                inputStyle={styles.input}
              />
            </View>

            <View
              style={[
                styles.filterField,
                wide && { flex: 1 },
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
                wide && { flex: 1 },
                isNarrowWeb && styles.filterFieldFullWidthSmallWeb,
              ]}
            >
              {/* Skills filter — keeps the original chip multi-select UX
                  per user request: matching skills appear in a list
                  BELOW the row (so users can stack multiple chips), not
                  in a top-overlay dropdown. The actual filtering by
                  selected skill ids is done by the backend in
                  searchPeople() via the `skillIds` query param. */}
              <Text style={styles.filterLabel}>Skills</Text>
              <View style={styles.inputBox}>
                <Ionicons name="ribbon-outline" size={15} color="#FF0A6C" />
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

          {/* Selected chips + suggestions still render full-width below
              the row so they can wrap freely. */}
          <View style={styles.filterField}>

            {/* Selected skill chips — show under the input, pink so they
                visually anchor with the filter UI. Tap × to remove. */}
            {selectedSkills.length > 0 ? (
              <View style={styles.selectedWrap}>
                {selectedSkills.map((skill) => (
                  <Pressable
                    key={skill.id}
                    style={({ pressed }) => [
                      styles.selectedTag,
                      pressed && { opacity: 0.88 },
                    ]}
                    onPress={() => toggleSkill(skill)}
                  >
                    <Text style={styles.selectedTagText}>{skill.name}</Text>
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* Suggestions only appear once the user types — keeps the
                page from rendering a massive skill list by default. */}
            {loadingSkills ? (
              <ActivityIndicator color={PINK} style={{ marginTop: 8 }} />
            ) : skillSearch.length > 0 && filteredSkills.length > 0 ? (
              <View style={styles.suggestionsBox}>
                {filteredSkills.slice(0, 8).map((skill) => (
                  <Pressable
                    key={skill.id}
                    style={({ pressed }) => [
                      styles.suggestionItem,
                      pressed && { backgroundColor: PINK_LIGHT },
                    ]}
                    onPress={() => {
                      toggleSkill(skill);
                      setSkillSearch('');
                    }}
                  >
                    <Ionicons name="add-circle-outline" size={14} color={PINK} />
                    <Text style={styles.suggestionText}>{skill.name}</Text>
                  </Pressable>
                ))}
              </View>
            ) : skillSearch.length > 0 ? (
              <Text style={styles.suggestionEmpty}>
                No matching skills found.
              </Text>
            ) : (
              <Text style={styles.suggestionHint}>
                Start typing to add skill filters. Workers with all chosen
                skills will appear first.
              </Text>
            )}
          </View>
        </View>

        {/* CHIP-PILL FILTER ROW — sits between the text filters and
            the results. Multi-select: tap to toggle each chip on/off.
            "Worked with" restricts both sections to past hires;
            "Student" / "Other user" toggle the role mix. When both
            roles are off the list is empty (we render a friendly
            empty state). */}
        <View style={styles.chipBar}>
          <Text style={styles.chipBarLabel}>Quick filters</Text>
          <Text style={styles.chipBarHint}>
            Turn one or more on to narrow the list — combined with the
            Name / City / Skills filters above. Tap a chip again to
            switch it off.
          </Text>
          <View style={styles.chipBarRow}>
            <Pressable
              style={({ pressed }) => [
                styles.filterChip,
                workedWithOnly && styles.filterChipActive,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setWorkedWithOnly((v) => !v)}
            >
              <Ionicons
                name="time-outline"
                size={12}
                color={workedWithOnly ? '#FFFFFF' : PINK}
              />
              <Text
                style={[
                  styles.filterChipText,
                  workedWithOnly && styles.filterChipTextActive,
                ]}
              >
                Worked with
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.filterChip,
                showStudents && styles.filterChipActive,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setShowStudents((v) => !v)}
            >
              <Ionicons
                name="school-outline"
                size={12}
                color={showStudents ? '#FFFFFF' : PINK}
              />
              <Text
                style={[
                  styles.filterChipText,
                  showStudents && styles.filterChipTextActive,
                ]}
              >
                Students
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.filterChip,
                showOther && styles.filterChipActive,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setShowOther((v) => !v)}
            >
              <Ionicons
                name="briefcase-outline"
                size={12}
                color={showOther ? '#FFFFFF' : PINK}
              />
              <Text
                style={[
                  styles.filterChipText,
                  showOther && styles.filterChipTextActive,
                ]}
              >
                Other users
              </Text>
            </Pressable>
          </View>
        </View>

        {/* WORKED WITH section — only show when this business has past
            hires AND the user hasn't toggled the Worked-with chip
            (which would already be reflected in the Suggested
            section below). */}
        {workedWithList.length > 0 && !workedWithOnly ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionIconBox}>
                <Ionicons name="time-outline" size={15} color={PINK} />
              </View>
              <Text style={styles.sectionTitle}>Worked with you</Text>
              <Text style={styles.sectionCount}>{workedWithList.length}</Text>
            </View>
            <Text style={styles.sectionHint}>
              Workers you've completed jobs with before — rehire the
              ones you trust most.
            </Text>
            <View style={styles.list}>
              {workedWithList.map((person) => (
                <UserCard
                  key={`prev-${person.id}`}
                  person={person}
                  onPress={openProfile}
                  prior
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* SUGGESTED WORKERS — score-ranked list. Without filters the
            list reads as the marketplace's best matches; with filters
            it doubles as the matching-results section. Capped at
            MAX_SUGGESTIONS so the page stays performant on large
            databases. */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconBox}>
              <Ionicons name="sparkles-outline" size={15} color={PINK} />
            </View>
            <Text style={styles.sectionTitle}>
              {hasAnyFilter ? 'Matching results' : 'Suggested workers'}
            </Text>
            {!loading && scoredSuggestions.length > 0 ? (
              <Text style={styles.sectionCount}>
                {scoredSuggestions.length}
                {people.length > scoredSuggestions.length
                  ? ` of ${people.length}`
                  : ''}
              </Text>
            ) : null}
          </View>

          <Text style={styles.sectionHint}>
            Ranked by past collaboration with you, skill match, city and
            ratings. Tap any card to open the full profile.{' '}
            <Text style={styles.sectionHintAccent}>
              We show up to {MAX_SUGGESTIONS} workers — use the filters
              above if you don't see who you're looking for.
            </Text>
          </Text>

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={PINK} size="large" />
              <Text style={styles.loadingText}>Searching…</Text>
            </View>
          ) : scoredSuggestions.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="search-outline" size={32} color={PINK} />
              <Text style={styles.emptyTitle}>No workers match these filters</Text>
              <Text style={styles.emptyText}>
                {(!showStudents && !showOther)
                  ? 'You\'ve turned off both Students and Other users. Toggle at least one on to see results.'
                  : workedWithOnly && people.filter((p) => p.previouslyWorked).length === 0
                  ? "You haven't worked with anyone yet — turn off Worked-with to see new workers, or post a job to start hiring."
                  : 'Try widening your filters — clear a city, remove a skill, or toggle the chip filters above.'}
              </Text>
              {(hasAnyFilter || workedWithOnly || !showStudents || !showOther) ? (
                <Pressable
                  style={styles.emptyButton}
                  onPress={clearAllFilters}
                >
                  <Text style={styles.emptyButtonText}>Clear filters</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.list}>
              {scoredSuggestions.map((person) => (
                <UserCard
                  key={person.id}
                  person={person}
                  onPress={openProfile}
                />
              ))}
              {people.length > scoredSuggestions.length ? (
                <View style={styles.moreHint}>
                  <Ionicons name="filter-outline" size={14} color={PINK} />
                  <Text style={styles.moreHintText}>
                    Showing the top {scoredSuggestions.length} of {people.length}
                    {' '}matches. Use the filters above to narrow it down.
                  </Text>
                </View>
              ) : null}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

/* ─── User card ─── */

function UserCard({
  person,
  onPress,
  prior,
}: {
  person: Person;
  onPress: (person: Person) => void;
  prior?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.userCard,
        pressed && { opacity: 0.95, transform: [{ scale: 0.995 }] },
      ]}
      onPress={() => onPress(person)}
    >
      <View style={styles.userProfile}>
        {person.avatarUrl ? (
          <Image source={{ uri: person.avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarFallback}>
            <Text style={styles.avatarText}>
              {person.firstName.charAt(0)}
              {person.lastName.charAt(0)}
            </Text>
          </View>
        )}

        <View style={styles.userInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {person.firstName} {person.lastName}
            </Text>
            {prior || person.previouslyWorked ? (
              <View style={styles.priorBadge}>
                <Ionicons name="checkmark" size={10} color="#FFFFFF" />
                <Text style={styles.priorBadgeText}>Worked with</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.role} numberOfLines={1}>
            {person.userType === 'STUDENT'
              ? person.degreeLevel || 'Student'
              : person.occupation || 'Other User'}
          </Text>
          <View style={styles.metaRow}>
            {person.city ? (
              <View style={styles.metaPill}>
                <Ionicons name="location-outline" size={11} color={TEXT_MUTED} />
                <Text style={styles.metaPillText}>{person.city}</Text>
              </View>
            ) : null}
            <View style={styles.metaPill}>
              <Ionicons name="star" size={11} color={PINK} />
              <Text style={styles.metaPillText}>
                {person.averageStars
                  ? Number(person.averageStars).toFixed(1)
                  : 'No rating'}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {person.skills && person.skills.length > 0 ? (
        <View style={styles.skillsWrap}>
          {person.skills.slice(0, 6).map((skill) => (
            <View key={skill.id} style={styles.skillTag}>
              <Text style={styles.skillTagText}>{skill.name}</Text>
            </View>
          ))}
          {person.skills.length > 6 ? (
            <View style={[styles.skillTag, styles.skillTagMore]}>
              <Text style={styles.skillTagText}>
                +{person.skills.length - 6}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* No per-card "tap to open" pill — the top-of-section banner
          already tells the user the cards are interactive, and the
          duplication on every card felt visually noisy. */}
    </Pressable>
  );
}

/* ─── Styles ─── */

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 28 : 14,
    paddingBottom: 100,
    alignItems: 'center',
  },
  pageInner: {
    width: '100%',
    maxWidth: 1100,
    gap: 14,
  },

  /* Header */
  headerStrip: { gap: 8 },
  headerChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  headerChipText: { color: PINK, fontWeight: '900', fontSize: 11 },
  title: {
    fontSize: isWeb ? 28 : 22,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  subtitle: {
    fontSize: 13,
    color: TEXT_MUTED,
    lineHeight: 19,
    fontWeight: '600',
  },

  /* Filters card */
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
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtersHeaderText: {
    fontSize: 14,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  clearButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  clearButtonText: { color: PINK, fontSize: 11, fontWeight: '900' },

  filterRow: {
    flexDirection: 'row',
    gap: isWeb ? 10 : 6,
  },
  // Mobile keeps the 3 filter fields on a SINGLE row (the user
  // asked for this) — `filterRowStacked` no longer flips to a
  // column. Each filterField below has flex:1 + minWidth:0 so they
  // share the row evenly and don't push each other off-screen.
  filterRowStacked: { flexDirection: 'row' },
  // Narrow-web ONLY — overrides the row direction to column. The user
  // reported the Skills field (last in the row) overflowing the card
  // on a phone-sized browser window; stacking fixes that and gives
  // every field its full container width. Native + wide-web are
  // untouched.
  filterRowStackedSmallWeb: {
    flexDirection: 'column',
    gap: 10,
  },
  filterField: { gap: 4, flex: isWeb ? undefined : 1, minWidth: 0 },
  // Narrow-web companion to filterRowStackedSmallWeb — cancels the
  // `wide && { flex: 1 }` from the wide-web row so each stacked
  // field stretches to 100% of the column width.
  filterFieldFullWidthSmallWeb: {
    flex: undefined as any,
    width: '100%',
    alignSelf: 'stretch',
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: TEXT_MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginLeft: 2,
  },
  // Pink-contour filter input — matches the rest of the app's filter
  // strips. Mobile shrinks height + paddings + font so 3 fields can
  // share one row on a phone width without truncating.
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
    color: TEXT_DARK,
    fontWeight: '700',
    outlineStyle: 'none' as any,
  },
  // CityField input style override — exact dimensions of the
  // sibling `inputBox` pill so the City field sits perfectly level
  // with the other two filters in the row (was 46 / 14 / 13.5,
  // which left the city input taller and pushed it out of
  // alignment with the FilterAutocomplete pills).
  cityInputOverride: {
    height: isWeb ? 44 : 38,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFD8E7',
    paddingHorizontal: isWeb ? 12 : 8,
    fontSize: isWeb ? 13 : 11,
    color: TEXT_DARK,
  },

  /* Selected skill chips & suggestions */
  selectedWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  selectedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: PINK,
  },
  selectedTagText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },

  suggestionsBox: {
    marginTop: 8,
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  suggestionText: {
    fontSize: 12.5,
    color: TEXT_DARK,
    fontWeight: '800',
  },
  suggestionEmpty: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontWeight: '700',
    fontStyle: 'italic',
    marginTop: 8,
  },
  suggestionHint: {
    fontSize: 11.5,
    color: TEXT_MUTED,
    fontWeight: '700',
    marginTop: 6,
    lineHeight: 16,
  },

  /* Section */
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F6',
  },
  sectionIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: PINK_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '900',
    color: TEXT_DARK,
  },
  sectionCount: {
    fontSize: 11,
    fontWeight: '900',
    color: PINK,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  // Soft pink-tinted helper line under a section header. Used to
  // explain the section's purpose (e.g. "Workers you've completed
  // jobs with before").
  sectionHint: {
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
    marginTop: 4,
    marginBottom: 10,
  },
  // Pink accent inline with the section hint — used to call out the
  // "showing top N" cap so the user notices the limit without it
  // feeling like an error.
  sectionHintAccent: {
    color: PINK,
    fontWeight: '900',
  },

  // Chip-pill filter row sitting between the text filters and the
  // results sections. Multi-select; tap to toggle each chip on/off.
  // Pink filled when active, pink outline when inactive.
  chipBar: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 14 : 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    gap: 8,
  },
  chipBarLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  // Plain-language hint under the label so the user knows the chips
  // ADD to the text filters rather than replace them.
  chipBarHint: {
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
    marginTop: 2,
    marginBottom: 2,
  },
  chipBarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: PINK_BORDER,
  },
  filterChipActive: {
    backgroundColor: PINK,
    borderColor: PINK,
    shadowColor: PINK,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  filterChipText: {
    color: PINK,
    fontSize: 12,
    fontWeight: '900',
  },
  filterChipTextActive: { color: '#FFFFFF' },

  list: { gap: 12 },

  /* User card — pink-tinted so it reads as clickable. */
  userCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    gap: 10,
    shadowColor: PINK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  userProfile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 16,
  },
  avatarFallback: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: PINK, fontWeight: '900', fontSize: 14 },
  userInfo: { flex: 1, minWidth: 0, gap: 3 },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  name: { fontSize: 14, fontWeight: '900', color: TEXT_DARK, flexShrink: 1 },
  role: { fontSize: 12, color: TEXT_MUTED, fontWeight: '700' },
  metaRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 2 },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  metaPillText: { fontSize: 10.5, color: TEXT_DARK, fontWeight: '800' },

  priorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: PINK,
  },
  priorBadgeText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '900' },

  skillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  skillTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
  },
  skillTagMore: {
    backgroundColor: '#FFFFFF',
    borderColor: '#ECECF2',
  },
  skillTagText: { fontSize: 10.5, color: PINK, fontWeight: '900' },

  // Subtle pink "tap to open" hint at the bottom-right of each card —
  // replaces the bulky "View profile" pill since the whole card is
  // already the tap target.
  tapHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
    marginTop: 2,
  },
  tapHintText: {
    color: PINK,
    fontSize: 11,
    fontWeight: '900',
  },
  // Pink-tinted "tap any card" hint shown above the worker list, plus
  // the "showing N of M" hint at the bottom of the unfiltered cap.
  openHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 4,
  },
  openHintText: {
    color: TEXT_DARK,
    fontSize: 11.5,
    fontWeight: '700',
  },
  moreHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    borderRadius: 12,
    padding: 12,
    marginTop: 6,
  },
  moreHintText: {
    flex: 1,
    color: TEXT_DARK,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '600',
  },

  /* States */
  loadingBox: {
    padding: 30,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: { fontSize: 12, color: TEXT_MUTED, fontWeight: '700' },
  emptyBox: {
    padding: 26,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: '900', color: TEXT_DARK, marginTop: 4 },
  emptyText: {
    fontSize: 12.5,
    color: TEXT_MUTED,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 320,
    fontWeight: '700',
  },
  emptyButton: {
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: PINK,
  },
  emptyButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
});
