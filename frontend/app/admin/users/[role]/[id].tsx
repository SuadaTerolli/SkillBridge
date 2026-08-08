import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Linking,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import { useAdminPopup } from '@/components/AdminPopup';
import BusinessMapView from '@/components/BusinessMapView';
import MediaViewer, { MediaKind } from '@/components/MediaViewer';
import { API_BASE_URL, getAccessToken } from '@/lib/api';
import { useAdminAuth } from '@/lib/adminAuth';

const isWeb = Platform.OS === 'web';

type UserRole = 'student' | 'other_user' | 'business' | 'admin';

/* ─── Field classification ───────────────────────────────────────────── */

/** Fields we never want to surface — internal ids and bookkeeping. */
const HIDDEN_FIELDS = new Set<string>([
  'id', 'userId', 'authUserId', 'addedBy', 'approvedBy',
  // The hero strip shows these; suppress them in the detail grid.
  'firstName', 'lastName', 'businessName', 'companyName',
  'avatarUrl', 'logoUrl', 'isSuperAdmin', 'permissions',
  // Business map is rendered explicitly above.
  'latitude', 'longitude',
]);

const IMAGE_FIELDS = new Set<string>([
  'studentCardUrl', 'photoUrl', 'profilePictureUrl',
]);

const DOCUMENT_FIELDS = new Set<string>([
  'cvUrl', 'resumeUrl', 'documentUrl',
]);

const DATE_FIELDS = new Set<string>([
  'createdAt', 'updatedAt', 'lastLoginAt',
  'approvedAt', 'accountExpiresAt', 'addedAt',
  'dateOfBirth', 'startedAt', 'completedAt',
]);

/** Per-role group definitions. Each role gets exactly the groups +
 *  fields that apply to it, so we always render a *complete* profile —
 *  empty slots included — and never leak business fields into a student
 *  card or vice versa.
 *
 *  Field names come from the backend response DTOs:
 *    StudentResponse uses     `address`, `city`, `country`, `universityName`, `fieldOfStudy`, …
 *    BusinessResponse uses    `businessAddress`, `businessCity`, `businessCountry`, `industry`, …
 *    OtherUserResponse uses   `address`, `city`, `country`, `occupation`, `workExperienceYears`
 *    AdminResponse uses       email/phone + bookkeeping
 */
type GroupKey = 'identity' | 'contact' | 'location' | 'education' | 'work' | 'business' | 'account' | 'about';
type GroupDef = {
  key: GroupKey;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  fields: string[];
};

// Layout that mirrors the user's own profile page (student/profile.tsx,
// business/profile.tsx, other-user/profile.tsx): one Identity card
// holding the basic personal info (including phone), a Location card, a
// role-specific card (Education / Business / Work), and an Account
// Status card with the bookkeeping fields. Phone lives in Identity now
// — not in a separate Contact card — so the admin view reads as the
// same family as the user's own profile.
const GROUPS_BY_ROLE: Record<UserRole, GroupDef[]> = {
  student: [
    {
      key: 'identity', title: 'Identity', icon: 'person-outline',
      fields: ['email', 'phone', 'dateOfBirth', 'gender', 'authProvider', 'bio'],
    },
    // Account status is the admin's #1 concern when opening a student
    // profile (approved? active? when does the free year expire?), so
    // it lives right after Identity. The status / stars / reviews
    // trio is listed FIRST so they wrap into a single 3-up row at
    // the top of the card on mobile.
    {
      key: 'account', title: 'Account status', icon: 'shield-checkmark-outline',
      fields: ['approvalStatus', 'averageStars', 'reviewCount', 'isActive', 'createdAt', 'approvedAt', 'accountExpiresAt', 'lastLoginAt'],
    },
    // Location field order is country / city (pair) then postalCode /
    // address (pair) so both rows render two-up on a phone.
    {
      key: 'location', title: 'Location', icon: 'location-outline',
      fields: ['country', 'city', 'postalCode', 'address'],
    },
    {
      key: 'education', title: 'Education', icon: 'school-outline',
      fields: ['universityName', 'fieldOfStudy', 'degreeLevel', 'enrollmentYear', 'graduationYear'],
    },
  ],
  business: [
    // Description gets its own full-width "About" row at the top of
    // the page so paragraph text isn't crammed into the Identity chip
    // grid. The chip renderer hides empty fields so this section
    // gracefully disappears if the business has no description.
    {
      key: 'about', title: 'About this business', icon: 'document-text-outline',
      fields: ['description'],
    },
    {
      key: 'identity', title: 'Identity', icon: 'business-outline',
      fields: ['email', 'phone', 'contactEmail', 'contactPersonName', 'authProvider'],
    },
    // Business-details field order pairs industry / taxId on row 1
    // and companySize / foundedYear on row 2 (websiteUrl falls below
    // as a full-width row because URLs need the space).
    {
      key: 'business', title: 'Business details', icon: 'briefcase-outline',
      fields: ['industry', 'taxId', 'companySize', 'foundedYear', 'websiteUrl'],
    },
    // Status / stars / reviews trio FIRST so the row wraps three-up
    // at the top of the card on mobile.
    {
      key: 'account', title: 'Account status', icon: 'shield-checkmark-outline',
      fields: ['isActive', 'averageStars', 'reviewCount', 'createdAt', 'lastLoginAt'],
    },
    // Location stays last so the side-by-side chips + map block claims
    // a clean full-width row at the bottom of the page. Country/city
    // pair, postalCode/businessAddress pair.
    {
      key: 'location', title: 'Location', icon: 'location-outline',
      fields: ['businessCountry', 'businessCity', 'postalCode', 'businessAddress'],
    },
  ],
  other_user: [
    {
      key: 'identity', title: 'Identity', icon: 'person-outline',
      fields: ['email', 'phone', 'dateOfBirth', 'gender', 'authProvider', 'bio'],
    },
    // Status / stars / reviews trio FIRST so they wrap into a single
    // three-up row at the top of the Account-status card on mobile.
    {
      key: 'account', title: 'Account status', icon: 'shield-checkmark-outline',
      fields: ['isActive', 'averageStars', 'reviewCount', 'createdAt', 'lastLoginAt'],
    },
    // Country/city pair on row 1, postalCode/address pair on row 2.
    {
      key: 'location', title: 'Location', icon: 'location-outline',
      fields: ['country', 'city', 'postalCode', 'address'],
    },
    // Occupation + years of experience are both short enough to share
    // a row via PAIRABLE_FIELDS.
    {
      key: 'work', title: 'Work', icon: 'briefcase-outline',
      fields: ['occupation', 'workExperienceYears'],
    },
  ],
  admin: [
    {
      key: 'identity', title: 'Identity', icon: 'person-outline',
      fields: ['email', 'phone', 'authProvider'],
    },
    {
      key: 'account', title: 'Account status', icon: 'shield-checkmark-outline',
      fields: ['isActive', 'createdAt', 'lastLoginAt', 'addedByEmail', 'addedAt'],
    },
  ],
};

const DOCS_BY_ROLE: Record<UserRole, string[]> = {
  student: ['studentCardUrl', 'cvUrl'],
  business: [],
  other_user: ['cvUrl'],
  admin: [],
};

// Legacy generic document field list — kept so the DocsCard component
// and IMAGE_FIELDS / DOCUMENT_FIELDS checks still work.
const DOCUMENT_GROUP_FIELDS = ['cvUrl', 'resumeUrl', 'documentUrl', 'studentCardUrl', 'photoUrl', 'profilePictureUrl'];

type FieldEntry = {
  key: string;
  label: string;
  value: any;
};

function prettyLabel(key: string) {
  if (key === 'cvUrl') return 'CV';
  if (key === 'studentCardUrl') return 'Student Card';
  if (key === 'addedByEmail') return 'Added By';
  if (key === 'websiteUrl') return 'Website';
  if (key === 'taxId') return 'Tax ID';
  if (key === 'contactPersonName') return 'Contact Person';
  // Strip the "business" prefix on the business-specific location fields
  // so the chip label reads "Address" not "Business Address" — keeps the
  // location card visually consistent across roles.
  if (key === 'businessAddress') return 'Address';
  if (key === 'businessCity') return 'City';
  if (key === 'businessCountry') return 'Country';
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\s*Url\b/, '')
    .trim();
}

/** A value is "empty" when it's null, undefined, '', or a NaN number. We
 *  intentionally treat boolean false and numeric 0 as meaningful, so an
 *  inactive account still shows the "isActive: No" chip. */
function isEmptyValue(value: any): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string' && value.trim() === '') return true;
  if (typeof value === 'number' && Number.isNaN(value)) return true;
  return false;
}

function classify(role: UserRole, payload: Record<string, any>) {
  const groupDefs = GROUPS_BY_ROLE[role] ?? [];

  // Build the per-role groups by pulling each expected field straight from
  // the payload — even when null/missing. We deliberately keep empty slots
  // so the profile always looks "complete" and stable, with a muted "—"
  // placeholder for fields the user hasn't filled in yet.
  const groups = groupDefs.map((g) => ({
    ...g,
    items: g.fields
      .filter((key) => !HIDDEN_FIELDS.has(key))
      .map((key) => {
        const raw = payload[key];
        // Drop nested objects (we wouldn't know how to render them).
        const value = raw !== null && typeof raw === 'object' ? null : raw;
        const entry: FieldEntry = { key, label: prettyLabel(key), value };
        return entry;
      }),
  }));

  // Documents — always include every expected doc for the role so the
  // slot renders with a "Not provided" state when the URL is empty. That
  // way student card / CV always have a visible spot.
  const docFields = DOCS_BY_ROLE[role] ?? [];
  const docs: FieldEntry[] = docFields.map((key) => {
    const raw = payload[key];
    const value = raw !== null && typeof raw === 'object' ? null : raw;
    return { key, label: prettyLabel(key), value };
  });

  // Leftover — anything in the payload that isn't covered above and isn't
  // already shown in the hero. Keeps us forward-compatible if the backend
  // adds a new field we haven't classified yet.
  const consumed = new Set<string>([
    ...groupDefs.flatMap((g) => g.fields),
    ...docFields,
    ...DOCUMENT_GROUP_FIELDS, // legacy alternates
    ...HIDDEN_FIELDS,
  ]);
  const leftover: FieldEntry[] = [];
  for (const key of Object.keys(payload)) {
    if (consumed.has(key)) continue;
    const value = payload[key];
    if (value !== null && typeof value === 'object') continue;
    if (isEmptyValue(value)) continue;
    leftover.push({ key, label: prettyLabel(key), value });
  }

  return { groups, docs, leftover };
}

/* ─── Data fetching ──────────────────────────────────────────────────── */

async function getRawUserPayload(role: UserRole, id: string): Promise<Record<string, any> | null> {
  const token = await getAccessToken();
  if (!token) return null;
  const headers = { Authorization: `Bearer ${token}` };
  let url: string;
  if (role === 'student') url = `${API_BASE_URL}/api/admin/students/${id}`;
  else if (role === 'other_user') url = `${API_BASE_URL}/api/admin/other-users/${id}`;
  else if (role === 'business') url = `${API_BASE_URL}/api/admin/businesses/${id}`;
  else url = `${API_BASE_URL}/api/admin/admins/${id}`;
  const res = await fetch(url, { headers });
  if (!res.ok) return null;
  return await res.json();
}

async function deleteUserAccount(role: UserRole, id: string) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not signed in');
  const url =
    role === 'admin'
      ? `${API_BASE_URL}/api/admin/admins/${id}`
      : `${API_BASE_URL}/api/admin/users/${role}/${id}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) return;

  const text = await res.text().catch(() => '');

  // Stale-state escape hatch: a known Hibernate quirk fires
  // `ObjectOptimisticLockingFailureException / StaleStateException`
  // ("Batch update returned unexpected row count from update [0];
  // actual row count: 0; expected: 1") AFTER the row has actually
  // been deleted in the same transaction. The user reported seeing
  // this exact error even though the user was gone from the list.
  // The backend fix lives in UserDeletionServiceImpl (em.clear() +
  // native DELETE WHERE id=?), but until the server picks that up
  // we verify with a follow-up GET — if the user is genuinely gone,
  // we treat the original DELETE as having succeeded so the admin
  // sees the proper success popup instead of a 500.
  if (
    text.includes('StaleStateException')
    || text.includes('ObjectOptimisticLockingFailureException')
    || text.includes('unexpected row count from update [0]')
  ) {
    try {
      // Map the frontend role string to the backend's plural path
      // segment. Note that other_user maps to other-users (hyphen,
      // not underscore_s) — see AdminController.getOtherUserDetail.
      const pathByRole: Record<string, string> = {
        student: 'students',
        business: 'businesses',
        other_user: 'other-users',
        admin: 'admins',
      };
      const segment = pathByRole[role] ?? `${role}s`;
      const verifyUrl = `${API_BASE_URL}/api/admin/${segment}/${id}`;
      const verify = await fetch(verifyUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (verify.status === 404) return; // confirmed deleted
    } catch { /* fall through to throw */ }
  }

  throw new Error(text || `Delete failed (${res.status})`);
}

/* ─── Value formatting ───────────────────────────────────────────────── */

function formatScalar(value: any): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function formatDate(value: any): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  const hasTime = String(value).includes('T') || String(value).includes(':');
  if (!hasTime) {
    return d.toLocaleDateString(undefined, {
      year: 'numeric', month: 'long', day: 'numeric',
    });
  }
  return d.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function renderValue(field: FieldEntry) {
  if (DATE_FIELDS.has(field.key)) return formatDate(field.value);
  if (field.key === 'approvalStatus' && typeof field.value === 'string') {
    return field.value.charAt(0) + field.value.slice(1).toLowerCase();
  }
  if (field.key === 'authProvider' && typeof field.value === 'string') {
    return field.value === 'email' ? 'Email & password' :
           field.value === 'google' ? 'Google' : field.value;
  }
  // Company size is stored as a SIZE_x_y enum — render as a human band.
  if (field.key === 'companySize' && typeof field.value === 'string') {
    switch (field.value) {
      case 'SIZE_1_10': return '1 – 10 employees';
      case 'SIZE_11_50': return '11 – 50 employees';
      case 'SIZE_51_200': return '51 – 200 employees';
      case 'SIZE_201_500': return '201 – 500 employees';
      case 'SIZE_500_PLUS': return '500+ employees';
      default: return field.value;
    }
  }
  return formatScalar(field.value);
}

/* ─── Atomic components ──────────────────────────────────────────────── */

// Long-form fields that always claim a full-width row, even in the
// two-column grid. Address / bio / description naturally wrap onto
// multiple lines, so squeezing them into a half-width slot makes the
// Location and Identity cards look ragged. Forcing them full-width
// keeps the chip grid balanced.
// Only the genuinely long-form text blocks stay full-width on mobile.
// Address used to live here too, but the user asked for postal + address
// to share a row, so it's now in PAIRABLE_FIELDS instead.
const FULL_WIDTH_FIELDS = new Set([
  'bio',
  'description',
]);

// Fields short enough to safely sit two-up on a phone viewport. Pairing
// country with city / postal with address / industry with tax-id cuts
// the height of the cards roughly in half on mobile without truncating
// any value. Anything not listed here (and not in FULL_WIDTH_FIELDS or
// THIRD_WIDTH_FIELDS) stays full-width on mobile.
const PAIRABLE_FIELDS = new Set([
  'country',
  'city',
  'postalCode',
  'address',
  'businessCountry',
  'businessCity',
  'businessAddress',
  'gender',
  'dateOfBirth',
  'enrollmentYear',
  'graduationYear',
  'degreeLevel',
  'foundedYear',
  'companySize',
  'workExperienceYears',
  'industry',
  'taxId',
  'occupation',
]);

// Fields tight enough to sit three-up. Used for the "status + stars +
// reviews" row at the top of each Account status card so the page
// opens with the metrics the admin actually scans first. Each chip
// flex-basis 31% so three fit in a single row on a phone.
const THIRD_WIDTH_FIELDS = new Set([
  'approvalStatus',
  'isActive',
  'averageStars',
  'reviewCount',
]);

function FieldChip({
  field,
  twoColumn,
  forceFullWidth = false,
}: {
  field: FieldEntry;
  twoColumn: boolean;
  /** Force the chip onto its own row regardless of the PAIRABLE /
   *  twoColumn heuristics. Used by the business Location card so all
   *  4 location fields (country / city / postal / address) each get
   *  their own row instead of being grouped 2-by-2. */
  forceFullWidth?: boolean;
}) {
  // Make linkable values clickable: website URL, phone.
  const isLink =
    field.key === 'websiteUrl' &&
    typeof field.value === 'string' && field.value.startsWith('http');
  const isPhone =
    field.key === 'phone' && typeof field.value === 'string' && field.value;

  const isFull = forceFullWidth || FULL_WIDTH_FIELDS.has(field.key);
  // Three-up status fields (approvalStatus / isActive / averageStars /
  // reviewCount) get the smallest chip slot so they pair as a single
  // metric row at the top of the Account-status card.
  const isThird = !isFull && THIRD_WIDTH_FIELDS.has(field.key);
  // Pair-eligible short fields stay 2-up on a phone too, so the
  // Identity / Location cards aren't one tall column of single-chip
  // rows. Long-form fields (bio, description) override this via
  // FULL_WIDTH_FIELDS.
  const useHalfWidth =
    !isFull && !isThird && (twoColumn || PAIRABLE_FIELDS.has(field.key));

  const valueNode = (
    <Text
      style={[styles.fieldValue, isLink && styles.fieldValueLink]}
      // Long values (emails, URLs, university names) used to overflow
      // the chip on a narrow viewport because there was no upper bound
      // on lines. Two lines is enough for any realistic value and stops
      // the chip from blowing wider than the card.
      numberOfLines={2}
    >
      {renderValue(field)}
    </Text>
  );

  return (
    <View
      style={[
        styles.fieldChip,
        useHalfWidth && styles.fieldChipHalf,
        isThird && styles.fieldChipThird,
        // Override the half-width sizing when the field is one of the
        // long-form ones — bio / description should always stretch
        // across the row so their wrapped text reads naturally.
        isFull && styles.fieldChipFull,
      ]}
    >
      <Text style={styles.fieldLabel}>{field.label}</Text>
      {isLink ? (
        <Pressable onPress={() => Linking.openURL(String(field.value))}>
          {valueNode}
        </Pressable>
      ) : isPhone ? (
        <Pressable onPress={() => Linking.openURL(`tel:${field.value}`)}>
          {valueNode}
        </Pressable>
      ) : (
        valueNode
      )}
    </View>
  );
}

function GroupCard({
  title,
  icon,
  items,
  twoColumn,
  trailing,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  items: FieldEntry[];
  twoColumn: boolean;
  /** Optional extra content rendered inside the card below the field grid
   *  — used to embed the business map inside the Location group so it
   *  reads as a single thing instead of two unrelated cards. */
  trailing?: React.ReactNode;
}) {
  return (
    <View style={styles.groupCard}>
      <View style={styles.groupHeader}>
        <View style={styles.groupIcon}>
          <Ionicons name={icon} size={16} color="#FF0A6C" />
        </View>
        <Text style={styles.groupTitle}>{title}</Text>
      </View>
      {/* groupGridStacked dropped on mobile — FieldChip now self-manages
          whether it's full or half-width (PAIRABLE_FIELDS), so the grid
          should always row+wrap. */}
      <View style={styles.groupGrid}>
        {items.map((f) => (
          <FieldChip key={f.key} field={f} twoColumn={twoColumn} />
        ))}
      </View>
      {trailing}
    </View>
  );
}

/** Single document tile — pink-filled with chevron when present, muted
 *  "Not provided" pill when empty. Tapping calls onOpen so the page can
 *  pop the shared in-app MediaViewer. */
function DocTile({
  label,
  icon,
  url,
  onOpen,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  url: string | null;
  onOpen?: (url: string) => void;
}) {
  if (url) {
    return (
      <Pressable
        style={({ pressed }) => [
          styles.docTile,
          styles.docTileActive,
          pressed && { opacity: 0.88 },
        ]}
        onPress={() => (onOpen ? onOpen(url) : Linking.openURL(url))}
        accessibilityLabel={`Open ${label}`}
      >
        <View style={styles.docTileIconActive}>
          <Ionicons name={icon} size={16} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={styles.docTileLabelActive}>{label}</Text>
          <Text style={styles.docTileSubActive} numberOfLines={1}>
            Tap to open
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
      </Pressable>
    );
  }
  return (
    <View style={[styles.docTile, styles.docTileEmpty]}>
      <View style={styles.docTileIconEmpty}>
        <Ionicons name={icon} size={16} color="#9CA3AF" />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.docTileLabel}>{label}</Text>
        <Text style={styles.docTileSubEmpty}>Not provided</Text>
      </View>
    </View>
  );
}

function DocsCard({ items }: { items: FieldEntry[] }) {
  return (
    <View style={styles.groupCard}>
      <View style={styles.groupHeader}>
        <View style={styles.groupIcon}>
          <Ionicons name="document-attach-outline" size={16} color="#FF0A6C" />
        </View>
        <Text style={styles.groupTitle}>Documents</Text>
      </View>
      <View style={styles.docsGrid}>
        {items.map((f) => {
          const url = typeof f.value === 'string' ? f.value : '';
          const isImage = IMAGE_FIELDS.has(f.key);
          const isDoc = DOCUMENT_FIELDS.has(f.key);
          return (
            <View key={f.key} style={styles.docTile}>
              <Text style={styles.docLabel}>{f.label}</Text>
              {url ? (
                isImage ? (
                  <Pressable
                    style={styles.docImageWrap}
                    onPress={() => Linking.openURL(url)}
                  >
                    <Image
                      source={{ uri: url }}
                      style={styles.docImage}
                      resizeMode="cover"
                    />
                    <View style={styles.docImageOverlay}>
                      <Ionicons name="expand-outline" size={14} color="#FFFFFF" />
                      <Text style={styles.docImageOverlayText}>Open</Text>
                    </View>
                  </Pressable>
                ) : isDoc ? (
                  <Pressable
                    style={styles.docButton}
                    onPress={() => Linking.openURL(url)}
                  >
                    <Ionicons name="document-text-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.docButtonText}>Open</Text>
                  </Pressable>
                ) : (
                  <Text style={styles.fieldValue}>{url}</Text>
                )
              ) : (
                <View style={styles.docEmpty}>
                  <Ionicons name="ellipse-outline" size={16} color="#9CA3AF" />
                  <Text style={styles.docEmptyText}>Not provided</Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/* ─── Screen ─────────────────────────────────────────────────────────── */

export default function UserDetailScreen() {
  const { role, id } = useLocalSearchParams<{
    role: UserRole;
    id: string;
  }>();

  const [payload, setPayload] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // PDF download spinner — only the PDF button needs busy state now
  // that the View job history button just navigates to a dedicated
  // page (see openHistoryPage). The modal state was removed.
  const [historyPdfBusy, setHistoryPdfBusy] = useState(false);
  // In-app media viewer state (avatar / student card / CV).
  const [viewer, setViewer] = useState<{
    visible: boolean;
    url: string | null;
    kind: MediaKind;
    title?: string;
    downloadName?: string;
  }>({ visible: false, url: null, kind: 'avatar' });
  const closeViewer = () => setViewer((v) => ({ ...v, visible: false }));
  const { has, me } = useAdminAuth();
  const { width } = useWindowDimensions();

  // Designed popups for "not allowed" notices, delete confirmation, and
  // delete errors — replaces the native alert()/Alert.alert pair.
  const popup = useAdminPopup();

  // Two columns only on properly roomy screens (tablets in landscape /
  // desktop). Previously kicked in at 760 which caught phones in
  // landscape and iPad-mini portrait, where the half-width chip
  // grid then overflowed the screen. Raised so phones stay in
  // single-column mode regardless of orientation.
  const twoColumn = width >= 900;

  // Self-detection: an admin can't manage permissions or delete themselves.
  const isSelf = role === 'admin' && !!me && !!id && me.id === id;

  // Super admin detection. Backend computes payload.isSuperAdmin already
  // (either addedBy is null or the admin holds every permission). Hide
  // both Manage Permissions and Delete when viewing one.
  const isSuperAdmin =
    role === 'admin' && payload?.isSuperAdmin === true;

  const requiredDeletePermission =
    role === 'admin' ? 'REMOVE_ADMINS' : 'DELETE_ACCOUNTS';
  const canDelete = has(requiredDeletePermission) && !isSelf && !isSuperAdmin;
  const canManagePermissions =
    role === 'admin' &&
    has('MANAGE_ADMIN_PERMISSIONS') &&
    !!id && !isSelf && !isSuperAdmin;

  /**
   * Navigate to the dedicated job-history page for this user, which
   * has its own All / In progress / Completed filter chips. Replaces
   * the in-page modal that lived here previously.
   */
  const openHistoryPage = () => {
    if (!role || !id) return;
    router.push(`/admin/users/${role}/${id}/jobs` as any);
  };

  /**
   * Pull the user's job-history PDF via the admin route
   * /api/admin/users/{type}/{id}/history/pdf.
   *
   * The trick that was missing before: on web (react-native-web)
   * `document.createElement('a').click()` does NOT trigger a download
   * unless the anchor is actually attached to the document body. We
   * append + click + remove, which is the standard browser pattern
   * and works in every modern browser.
   *
   * On native we fall back to expo-sharing via the saveAndSharePdf
   * helper the rest of the app uses (it opens the system share
   * sheet so the user can pick Files / iCloud Drive / etc.).
   */
  const downloadHistoryPdf = async () => {
    if (historyPdfBusy) return;
    setHistoryPdfBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        popup.show({
          variant: 'error',
          title: "Couldn't download",
          message: 'You need to be signed in as an admin.',
        });
        return;
      }
      const typeSegment = role === 'business' ? 'business'
        : role === 'other_user' ? 'other_user' : 'student';
      const url = `${API_BASE_URL}/api/admin/users/${typeSegment}/${id}/history/pdf`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        popup.show({
          variant: 'error',
          title: "Couldn't download",
          message: text || `History PDF failed (HTTP ${res.status}).`,
        });
        return;
      }
      const blob = await res.blob();
      const filename = `job-history-${headerName || id}.pdf`.replace(/\s+/g, '-');
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        // Web: must attach the anchor to the DOM before click() so
        // Chrome / Safari / Firefox all honour the download. Removing
        // and revoking on a microtask keeps the temporary anchor out
        // of the live DOM.
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          try { document.body.removeChild(a); } catch { /* removed already */ }
          URL.revokeObjectURL(objectUrl);
        }, 0);
        return;
      }
      // Native: share via the system share-sheet so the admin can save
      // to Files / iCloud Drive / etc. Re-uses the helper from
      // lib/nativeUpload to keep one share-PDF path across the app.
      const arrayBuffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const { saveAndSharePdf } = await import('@/lib/nativeUpload');
      await saveAndSharePdf({ bytes, filename });
    } catch (err: any) {
      popup.show({
        variant: 'error',
        title: "Couldn't download",
        message: err?.message || 'Try again in a moment.',
      });
    } finally {
      setHistoryPdfBusy(false);
    }
  };

  useEffect(() => {
    if (!role || !id) return;
    const loadDetails = async () => {
      setLoading(true);
      const result = await getRawUserPayload(role, id);
      if (result == null) setNotFound(true);
      else setPayload(result);
      setLoading(false);
    };
    loadDetails();
  }, [role, id]);

  const handleDelete = async () => {
    if (!role || !id) return;

    if (isSelf) {
      popup.show({
        variant: 'error',
        title: 'Action not allowed',
        message:
          "You can't delete your own account. Please ask another admin " +
          "with the Remove Admins permission to do it for you.",
      });
      return;
    }
    if (isSuperAdmin) {
      popup.show({
        variant: 'error',
        title: 'Super admin locked',
        message:
          "Super admins cannot be deleted — not by you, not by any other " +
          "admin. Their permissions and account are immutable.",
      });
      return;
    }

    // Cross-platform confirm via the AdminPopup 'confirm' variant. Returns
    // true if the user picked Delete, false on cancel or scrim-tap.
    const confirmed = await new Promise<boolean>((resolve) =>
      popup.show({
        variant: 'confirm',
        title: 'Delete this account?',
        message: 'This action cannot be undone.',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        onClose: resolve,
      }),
    );
    if (!confirmed) return;

    // Four-step strictly-sequenced flow:
    //   1. Show a no-button "Deleting account…" loading popup so the
    //      admin gets visual feedback DURING the API call (otherwise
    //      the screen looked frozen during the cascading server-side
    //      delete and the success popup felt like it appeared out of
    //      nowhere).
    //   2. AWAIT the DELETE — this is the part that takes time. The
    //      success popup CANNOT show before the await resolves; the
    //      loading popup stays on screen until then.
    //   3. ONLY after the delete fully succeeds do we swap the
    //      loading popup for the "Account deleted" success popup
    //      with an OK button.
    //   4. The admin taps OK → THAT's when we navigate back.
    //
    // If the delete throws, we swap the loading popup for an error
    // popup instead. Either way, the success popup never appears
    // until the deletion is genuinely done.
    setDeleting(true);
    popup.show({
      variant: 'loading',
      title: 'Deleting account…',
      message: "Please don't close this page — we're tidying up everything tied to this user.",
    });
    let deleteErr: any = null;
    try {
      await deleteUserAccount(role, id);
    } catch (err: any) {
      deleteErr = err;
    }
    setDeleting(false);
    // Dismiss the loading popup first so the next popup mounts cleanly.
    popup.dismiss(true);
    if (deleteErr) {
      popup.show({
        variant: 'error',
        title: 'Could not delete',
        message: deleteErr?.message || 'Please try again.',
      });
    } else {
      popup.show({
        variant: 'success',
        title: 'Account deleted',
        message: 'The user has been removed and notified.',
        confirmText: 'OK',
        onClose: () => router.back(),
      });
    }
  };

  /* ── Header strip data ── */
  const headerName = payload
    ? (role === 'business'
        ? String(payload.businessName ?? payload.companyName ?? '')
        : (String(payload.firstName ?? '') + ' ' + String(payload.lastName ?? '')).trim())
    : '';
  const headerImage = payload
    ? (payload.avatarUrl || payload.logoUrl || null)
    : null;
  const subtitleParts = payload
    ? [
        role === 'student'
          ? String(payload.universityName ?? '')
          : role === 'business'
          ? String(payload.industry ?? '')
          : '',
        payload.email ?? '',
      ].filter(Boolean)
    : [];

  /* ── Map data (business only) ── */
  const mapLat = payload?.latitude;
  const mapLng = payload?.longitude;
  const showMap =
    role === 'business' &&
    mapLat != null && mapLng != null &&
    mapLat !== '' && mapLng !== '' &&
    !Number.isNaN(Number(mapLat)) && !Number.isNaN(Number(mapLng));

  /* ── Classify remaining fields into groups ── */
  const { groups, docs, leftover } = payload
    ? classify(role, payload)
    : { groups: [], docs: [], leftover: [] };

  /* ── Permissions (admin only) ── */
  const adminPermissions: string[] =
    role === 'admin' && Array.isArray(payload?.permissions)
      ? payload.permissions
      : [];

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topRow}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color="#FF0A6C" />
        </Pressable>
        <Text style={styles.title}>User Details</Text>
      </View>

      {loading ? (
        <View style={styles.skeleton}>
          <ActivityIndicator size="large" color="#FF0A6C" />
        </View>
      ) : notFound || !payload ? (
        <View style={styles.skeleton}>
          <Text style={styles.skeletonText}>Could not load this account.</Text>
        </View>
      ) : (
        <>
          {/* HERO — soft pink banner with avatar/logo + name + role/super
              admin chips. Replaces the old field list at the top. */}
          <View style={styles.hero}>
            <View style={styles.heroAccent} pointerEvents="none" />
            <View style={styles.heroRow}>
              {headerImage ? (
                <Pressable
                  onPress={() =>
                    setViewer({
                      visible: true,
                      url: String(headerImage),
                      kind: 'avatar',
                      title:
                        role === 'business' ? 'Business logo' : 'Profile photo',
                    })
                  }
                  style={({ pressed }) => [pressed && { opacity: 0.85 }]}
                  accessibilityLabel="Open profile photo"
                >
                  <Image source={{ uri: headerImage }} style={styles.heroAvatar} />
                  <View style={styles.heroAvatarBadge} pointerEvents="none">
                    <Ionicons name="expand-outline" size={11} color="#FFFFFF" />
                  </View>
                </Pressable>
              ) : (
                <View style={styles.heroAvatarFallback}>
                  <Ionicons
                    name={role === 'business' ? 'business-outline' : 'person-outline'}
                    size={36}
                    color="#FF0A6C"
                  />
                </View>
              )}
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.heroName} numberOfLines={2}>
                  {headerName || '—'}
                </Text>
                {subtitleParts.length ? (
                  <Text style={styles.heroSubtitle} numberOfLines={2}>
                    {subtitleParts.join(' • ')}
                  </Text>
                ) : null}
                <View style={styles.chipRow}>
                  <View style={styles.roleChip}>
                    <Text style={styles.roleChipText}>{prettyRole(role)}</Text>
                  </View>
                  {isSuperAdmin ? (
                    <View style={styles.superAdminChip}>
                      <Ionicons name="shield-checkmark" size={12} color="#FFFFFF" />
                      <Text style={styles.superAdminChipText}>Super Admin</Text>
                    </View>
                  ) : null}
                  {payload.isActive === false ? (
                    <View style={styles.inactiveChip}>
                      <Text style={styles.inactiveChipText}>Inactive</Text>
                    </View>
                  ) : null}
                  {/* Reviews chip — only meaningful for the three end-
                      user roles (student / other_user / business).
                      Renders even when reviewCount is 0 so the admin
                      can preview the reviews page either way. */}
                  {role !== 'admin' ? (
                    <Pressable
                      style={({ pressed }) => [
                        styles.adminReviewsChip,
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => {
                        const reviewType =
                          role === 'business'
                            ? 'business'
                            : role === 'other_user'
                              ? 'other_user'
                              : 'student';
                        router.push(`/reviews/${reviewType}/${id}` as any);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="View this user's reviews"
                    >
                      <Ionicons name="star" size={11} color="#F2B100" />
                      <Text style={styles.adminReviewsChipText}>
                        {typeof payload?.averageStars === 'number'
                          ? Number(payload.averageStars).toFixed(1)
                          : '0.0'}{' '}
                        · {payload?.reviewCount ?? 0} reviews
                      </Text>
                      <Ionicons name="chevron-forward" size={10} color="#FF0A6C" />
                    </Pressable>
                  ) : null}
                </View>

                {/* View-job-history button. Two-up: open the in-page
                    modal listing accepted/completed jobs, or download
                    the PDF generated by the user's own
                    /api/users/me/history/pdf-style endpoint. Admin
                    users don't have a job history so we hide the
                    button entirely for them. */}
                {role !== 'admin' ? (
                  <View style={styles.adminHistoryRow}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.adminHistoryBtn,
                        pressed && { opacity: 0.88 },
                      ]}
                      onPress={openHistoryPage}
                    >
                      <Ionicons name="briefcase-outline" size={13} color="#FFFFFF" />
                      <Text style={styles.adminHistoryBtnText}>
                        View job history
                      </Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.adminHistoryGhost,
                        pressed && { opacity: 0.88 },
                      ]}
                      onPress={downloadHistoryPdf}
                      disabled={historyPdfBusy}
                    >
                      <Ionicons
                        name={historyPdfBusy ? 'hourglass-outline' : 'download-outline'}
                        size={13}
                        color="#FF0A6C"
                      />
                      <Text style={styles.adminHistoryGhostText}>
                        {historyPdfBusy ? 'Preparing…' : 'Download PDF'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            </View>
          </View>

          {/* Super-admin notice — a single locked card replacing the
              admin-action row + permissions list when the viewed row is
              a super admin. */}
          {isSuperAdmin ? (
            <View style={styles.superAdminCard}>
              <Ionicons name="lock-closed" size={18} color="#FF0A6C" />
              <Text style={styles.superAdminText}>
                This account is a Super Admin. Its permissions are full and
                cannot be changed, and the account cannot be deleted — not
                by you, not by any other admin.
              </Text>
            </View>
          ) : null}

          {/* GROUPED FIELDS — Identity, Contact, Location, Education,
              Business, Account status. Stacked into a single column on
              mobile, 2-up on a roomy screen via flexWrap.
              The Location group for businesses absorbs the map as
              "trailing content" so map + address sit inside the same card
              instead of being two separate boxes with their own padding. */}
          <View style={[styles.groupsRow, twoColumn && styles.groupsRowTwo]}>
            {groups.map((g) => {
              // Business location is a special case: chip grid on the
              // left, map on the right, side-by-side on web (stacked on
              // mobile). This keeps country / city / postal / address in
              // alignment with the map so the eye reads them together.
              if (role === 'business' && g.key === 'location') {
                const mapBlock = (
                  <View style={styles.mapInGroup}>
                    {showMap ? (
                      <BusinessMapView
                        latitude={mapLat as any}
                        longitude={mapLng as any}
                        businessName={String(payload.businessName ?? '')}
                      />
                    ) : (
                      <View style={styles.mapPlaceholder}>
                        <Ionicons name="map-outline" size={26} color="#FF0A6C" />
                        <Text style={styles.mapPlaceholderTitle}>
                          No location pinned yet
                        </Text>
                        <Text style={styles.mapPlaceholderSub}>
                          This business hasn't dropped a pin on the map.
                        </Text>
                      </View>
                    )}
                  </View>
                );
                return (
                  <View key={g.key} style={styles.groupFull}>
                    <View style={styles.groupCard}>
                      <View style={styles.groupHeader}>
                        <View style={styles.groupIcon}>
                          <Ionicons name={g.icon} size={16} color="#FF0A6C" />
                        </View>
                        <Text style={styles.groupTitle}>{g.title}</Text>
                      </View>
                      <View
                        style={[
                          styles.locationSplit,
                          !twoColumn && styles.locationSplitStacked,
                        ]}
                      >
                        <View
                          style={
                            twoColumn
                              ? styles.locationSplitChips
                              : { width: '100%' }
                          }
                        >
                          <View style={styles.groupGrid}>
                            {g.items.map((f) => (
                              <FieldChip
                                key={f.key}
                                field={f}
                                twoColumn={false}
                                // All 4 business-location fields (country
                                // / city / postal / address) each claim
                                // their own row instead of being grouped
                                // 2-by-2.
                                forceFullWidth
                              />
                            ))}
                          </View>
                        </View>
                        <View
                          style={
                            twoColumn
                              ? styles.locationSplitMap
                              : { width: '100%' }
                          }
                        >
                          {mapBlock}
                        </View>
                      </View>
                    </View>
                  </View>
                );
              }
              // "About this business" claims its own full-width row at
              // the top of the page so the description paragraph reads
              // naturally — never compressed into the 2-column grid.
              const isAboutRow = g.key === 'about';
              return (
                <View
                  key={g.key}
                  style={
                    isAboutRow || !twoColumn
                      ? styles.groupFull
                      : styles.groupHalf
                  }
                >
                  <GroupCard
                    title={g.title}
                    icon={g.icon}
                    items={g.items}
                    twoColumn={isAboutRow ? false : twoColumn}
                  />
                </View>
              );
            })}
          </View>

          {/* Documents + Additional info sit on the same row when both
              are present so the page doesn't leak two short cards down
              the column. Each half collapses to full width on mobile
              via the flex-wrap groupsRow. */}
          {(docs.length || leftover.length) ? (
            <View style={[styles.groupsRow, twoColumn && styles.groupsRowTwo]}>
              {docs.length ? (
                <View
                  style={
                    twoColumn && leftover.length
                      ? styles.groupHalf
                      : styles.groupFull
                  }
                >
                  <View style={styles.groupCard}>
                    <View style={styles.groupHeader}>
                      <View style={styles.groupIcon}>
                        <Ionicons name="document-attach-outline" size={16} color="#FF0A6C" />
                      </View>
                      <Text style={styles.groupTitle}>Documents</Text>
                    </View>
                    <View style={styles.docTilesRow}>
                      {docs.map((d) => {
                        const url = typeof d.value === 'string' ? d.value : null;
                        const isCv =
                          d.key === 'cvUrl' ||
                          d.key === 'resumeUrl' ||
                          d.key === 'documentUrl';
                        return (
                          <DocTile
                            key={d.key}
                            label={d.label}
                            icon={isCv ? 'document-text-outline' : 'card-outline'}
                            url={url}
                            onOpen={(u) =>
                              setViewer({
                                visible: true,
                                url: u,
                                kind: isCv ? 'pdf' : 'image',
                                title: d.label,
                                downloadName: isCv ? `${d.label}.pdf` : d.label,
                              })
                            }
                          />
                        );
                      })}
                    </View>
                  </View>
                </View>
              ) : null}

              {leftover.length ? (
                <View
                  style={
                    twoColumn && docs.length ? styles.groupHalf : styles.groupFull
                  }
                >
                  <GroupCard
                    title="Additional info"
                    icon="ellipsis-horizontal"
                    items={leftover}
                    twoColumn={twoColumn}
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          {/* ADMIN-ONLY: permission pills. Mirrors the "Your permissions"
              section on /admin/me. Hidden for super admins (they have
              everything by definition; the super-admin card already says so). */}
          {role === 'admin' && !isSuperAdmin && adminPermissions.length > 0 ? (
            <View style={styles.groupCard}>
              <View style={styles.groupHeader}>
                <View style={styles.groupIcon}>
                  <Ionicons name="key-outline" size={16} color="#FF0A6C" />
                </View>
                <Text style={styles.groupTitle}>Permissions</Text>
              </View>
              <View style={styles.permList}>
                {adminPermissions.map((p) => (
                  <View key={p} style={styles.permPill}>
                    <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                    <Text style={styles.permPillText}>
                      {prettyPermission(p)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </>
      )}

      {/* ACTION BUTTONS — Manage Permissions + Delete. Hidden when the
          row is the admin's own row OR a super admin (in which case the
          super-admin card above explains why). */}
      {!loading && payload && (canDelete || canManagePermissions) ? (
        <View style={styles.actionsRow}>
          {canManagePermissions ? (
            <Pressable
              style={styles.managePermissionsButton}
              onPress={() => router.push(`/admin/settings/${id}` as any)}
            >
              <Ionicons name="key-outline" size={18} color="#FFFFFF" />
              <Text style={styles.actionButtonText}>Manage Permissions</Text>
            </Pressable>
          ) : null}

          {canDelete ? (
            <Pressable
              style={[styles.deleteButton, deleting && { opacity: 0.6 }]}
              onPress={handleDelete}
              disabled={deleting}
            >
              <Ionicons name="trash-outline" size={18} color="#FFFFFF" />
              <Text style={styles.actionButtonText}>
                {deleting ? 'Deleting...' : 'Delete Account'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Self-view hint — only relevant for non-super admins. Super admins
          already see the bigger "Super Admin · locked" card above, which
          explains the same rule more strongly; duplicating the self-hint
          would just be noise. */}
      {!loading && isSelf && !isSuperAdmin ? (
        <View style={styles.selfHintCard}>
          <Ionicons name="information-circle-outline" size={20} color="#FF0A6C" />
          <Text style={styles.selfHintText}>
            This is your own admin account. You can't change your own
            permissions or delete yourself. Another admin with the Manage
            Admin Permissions or Remove Admins permission can do that for
            you.
          </Text>
        </View>
      ) : null}

      {/* Designed popups — confirm, error, and "not allowed" notices.
          Mounted at the end so they overlay anything above. */}
      {popup.element}

      {/* In-app media viewer — opens when avatar/logo/student card/CV is tapped. */}
      <MediaViewer
        visible={viewer.visible}
        url={viewer.url}
        kind={viewer.kind}
        title={viewer.title}
        downloadName={viewer.downloadName}
        onClose={closeViewer}
      />

    </ScrollView>
  );
}

function prettyRole(role: UserRole) {
  if (role === 'other_user') return 'Other User';
  return role.charAt(0).toUpperCase() + role.slice(1);
}

function prettyPermission(p: string) {
  return p
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ─── Styles ─────────────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  // ── Admin user hero: reviews chip + history button strip ──
  adminReviewsChip: {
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
  adminReviewsChipText: {
    color: '#FF0A6C',
    fontSize: 11.5,
    fontWeight: '900',
  },
  adminHistoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  adminHistoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#FF0A6C',
  },
  adminHistoryBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '900',
  },
  adminHistoryGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#FFF0F6',
    borderWidth: 1,
    borderColor: '#FF0A6C',
  },
  adminHistoryGhostText: {
    color: '#FF0A6C',
    fontSize: 12.5,
    fontWeight: '900',
  },

  // ── Job-history modal ──
  historyBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 5, 37, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  historyCard: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '80%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#FFD8E7',
    overflow: 'hidden',
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE9F2',
  },
  historyTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#100525',
  },
  historyCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0F6',
  },
  historyScroll: { paddingHorizontal: 14, paddingVertical: 12 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ECECF2',
    marginBottom: 8,
    backgroundColor: '#FAFAFD',
  },
  historyRowTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#100525',
  },
  historyRowMeta: {
    fontSize: 11.5,
    color: '#374151',
  },
  historyRowMetaDim: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  historyStatusChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  historyStatusChipLive: { backgroundColor: '#FFF0F6' },
  historyStatusChipDone: { backgroundColor: '#E8F9EF' },
  historyStatusChipText: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#100525',
  },
  historyEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
    gap: 10,
  },
  historyEmptyText: {
    color: '#6B7280',
    fontSize: 13,
    textAlign: 'center',
  },

  page: { flex: 1, backgroundColor: '#FFF7FB' },
  content: {
    padding: isWeb ? 28 : 14,
    paddingBottom: isWeb ? 36 : 120,
    gap: isWeb ? 12 : 10,
    // Cap how wide the page renders so the cards don't stretch into one
    // continuous strip on a 1600px monitor.
    maxWidth: 1400,
    width: '100%',
    alignSelf: 'center',
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 6,
  },
  backButton: {
    width: 42, height: 42, borderRadius: 14,
    backgroundColor: '#FFF0F6',
    alignItems: 'center', justifyContent: 'center',
  },
  title: {
    fontSize: isWeb ? 30 : 26,
    fontWeight: '900',
    color: '#100525',
  },

  /* ── Hero ── */
  hero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: isWeb ? 18 : 14,
    borderWidth: 1,
    borderColor: '#ECECF2',
    overflow: 'hidden',
    position: 'relative',
  },
  // Soft pink wash behind the avatar to give the hero some lift without
  // looking heavy. Sits behind the content via absolute fill.
  heroAccent: {
    position: 'absolute',
    top: 0, left: 0, right: 0, height: 76,
    backgroundColor: '#FFF0F6',
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    position: 'relative',
  },
  heroAvatar: {
    width: isWeb ? 76 : 62, height: isWeb ? 76 : 62,
    borderRadius: isWeb ? 24 : 20,
    borderWidth: 3, borderColor: '#FFFFFF',
  },
  // Small pink "click to expand" hint on the bottom-right corner of the
  // avatar so the affordance is discoverable. The image itself is the tap
  // target; this is purely decorative.
  heroAvatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FF0A6C',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarFallback: {
    width: isWeb ? 76 : 62, height: isWeb ? 76 : 62,
    borderRadius: isWeb ? 24 : 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 3, borderColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  heroName: {
    fontSize: isWeb ? 22 : 18,
    fontWeight: '900',
    color: '#100525',
  },
  heroSubtitle: {
    fontSize: isWeb ? 13 : 12,
    fontWeight: '700',
    color: '#6B7280',
  },

  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  roleChip: {
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFE4EE',
    borderWidth: 1, borderColor: '#FFB8D2',
  },
  roleChipText: {
    fontSize: 11, fontWeight: '900', color: '#FF0A6C',
  },
  superAdminChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FF0A6C',
  },
  superAdminChipText: {
    fontSize: 11, fontWeight: '900', color: '#FFFFFF',
  },
  inactiveChip: {
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#F1F1F6',
    borderWidth: 1, borderColor: '#E5E7EB',
  },
  inactiveChipText: {
    fontSize: 11, fontWeight: '900', color: '#6B7280',
  },

  /* ── Super admin notice ── */
  superAdminCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    borderWidth: 1, borderColor: '#FFD1E3',
  },
  superAdminText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#100525',
    lineHeight: 19,
  },

  /* ── Map (inline inside Location card) ── */
  mapInGroup: {
    width: '100%',
    // The map (BusinessMapView) now controls its own pixel height
    // via its `height` prop, so the wrapper just supplies the
    // rounded-corner chrome. Removing `flex:1` here is what
    // actually fixes the "admin business profile map blows up the
    // page" bug — flex:1 plus the @vis.gl Map's intrinsic-height
    // reporting was pushing this column to an unbounded height,
    // dragging the whole card row with it.
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#F1F1F6',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  // Side-by-side layout for the business Location card on web: chips on
  // the left half, map on the right half. alignItems:stretch combined
  // with flex:1 on the map makes the right side grow to match the
  // chip column's height exactly.
  locationSplit: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'stretch',
  },
  // Each split half needs to stretch vertically too so flex:1 inside
  // the map has a height to grow into.
  locationSplitHalf: {
    alignSelf: 'stretch',
    flexDirection: 'column',
  },
  locationSplitStacked: {
    flexDirection: 'column',
  },
  locationSplitChips: {
    flex: 1,
    minWidth: 0,
  },
  locationSplitMap: {
    flex: 1,
    minWidth: 0,
    // The map View inside this column uses flex:1 to grow vertically,
    // which requires this parent to be a flex column with stretch
    // sizing so there's a height to grow into.
    flexDirection: 'column',
    alignSelf: 'stretch',
  },
  // Empty-state placeholder shown inside the map slot when the business
  // hasn't set coordinates yet. Same shape as the business own-profile.
  // Same fixed pixel height as the live map (BusinessMapView's
  // default height) so the empty-state lines up with the loaded
  // state in the same slot.
  mapPlaceholder: {
    height: 200,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 18,
    backgroundColor: '#FFF0F6',
  },
  mapPlaceholderTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#100525',
  },
  mapPlaceholderSub: {
    fontSize: 11.5,
    color: '#6B7280',
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 16,
  },
  /* ── Documents (DocTile rows) — same shape as own-profile ── */
  docTilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  docTile: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 200,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  docTileActive: { backgroundColor: '#FF0A6C' },
  docTileEmpty: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
  },
  docTileIconActive: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center', justifyContent: 'center',
  },
  docTileIconEmpty: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: '#F1F1F6',
    alignItems: 'center', justifyContent: 'center',
  },
  docTileLabel: {
    fontSize: 11.5, fontWeight: '900',
    color: '#100525',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  docTileLabelActive: {
    fontSize: 11.5, fontWeight: '900',
    color: '#FFFFFF',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  docTileSubActive: { fontSize: 11, color: 'rgba(255,255,255,0.85)', fontWeight: '700' },
  docTileSubEmpty: { fontSize: 11, color: '#9CA3AF', fontWeight: '700' },

  /* ── Group cards ── */
  // Row of group cards. On mobile they're stacked; on web they wrap
  // 2-up so the page uses both halves of the screen.
  groupsRow: {
    flexDirection: 'column',
    gap: isWeb ? 12 : 10,
  },
  groupsRowTwo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    // Stretch the column heights so a half card that's naturally
    // shorter (e.g. "Additional info" with a few chips) grows to
    // match its row partner instead of leaving a ragged gap.
    alignItems: 'stretch',
  },
  groupHalf: {
    flexBasis: '49%',
    flexGrow: 1,
    minWidth: 320,
    // Inner card needs height:'100%' to actually fill the stretched
    // outer half — without this the half slot is tall but the white
    // card inside stays its natural size.
    flexDirection: 'column',
  },
  groupFull: {
    width: '100%',
  },

  groupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: isWeb ? 16 : 14,
    borderWidth: 1, borderColor: '#ECECF2',
    // Grow inside its half slot so paired cards share the same
    // height on web.
    flex: 1,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  groupIcon: {
    width: 26, height: 26, borderRadius: 8,
    backgroundColor: '#FFF0F6',
    alignItems: 'center', justifyContent: 'center',
  },
  groupTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#100525',
  },

  /* ── Group field grid ── */
  // Always row+wrap. The chip itself decides whether it's a full row
  // or half-width via the FieldChip props — that way SHORT pair-
  // eligible fields (country/city, postal/dob, …) can still sit two-up
  // on a phone, while long fields fall to their own row.
  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // Kept for callers that explicitly want a single column even on
  // web; no longer applied automatically on mobile.
  groupGridStacked: {
    flexDirection: 'column',
  },
  fieldChip: {
    backgroundColor: '#FAFAFD',
    borderWidth: 1,
    borderColor: '#ECECF2',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minHeight: 48,
    justifyContent: 'center',
    gap: 2,
    width: '100%',
  },
  // Half-width slot. On a 390-px phone the card has ~22 px of internal
  // padding on each side, so we need a minWidth small enough that two
  // chips + the 8-px gap can both fit (~155 px each). 180 used to be
  // the floor but that broke the wrap on small phones — chips fell
  // back to full-width even when both should pair.
  fieldChipHalf: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 140,
    width: undefined,
  },
  // Third-width slot for the "status + stars + reviews" row at the
  // top of the Account status card. Three of these fit comfortably
  // on a 390-px phone (3 × 31% + 2 × 8-px gap ≈ full width). The
  // tighter minWidth lets the wrap fall back gracefully on smaller
  // viewports.
  fieldChipThird: {
    flexBasis: '31%',
    flexGrow: 1,
    minWidth: 100,
    width: undefined,
  },
  // Forces a chip back to a full row even when the surrounding grid is
  // in 2-column mode. Used for bio / description / address so the
  // long-form text doesn't get cramped into a half slot.
  fieldChipFull: {
    flexBasis: '100%',
    minWidth: '100%',
    width: '100%',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7A7A8C',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  fieldValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#100525',
  },
  fieldValueLink: {
    color: '#FF0A6C',
    textDecorationLine: 'underline',
  },

  /* ── Documents card ── */
  docsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  docTile: {
    width: 180,
    backgroundColor: '#FAFAFD',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1, borderColor: '#ECECF2',
    gap: 10,
    alignItems: 'flex-start',
  },
  docLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7A7A8C',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  docImageWrap: {
    width: '100%',
    height: 110,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#F1F1F6',
    position: 'relative',
  },
  docImage: { width: '100%', height: '100%' },
  docImageOverlay: {
    position: 'absolute',
    bottom: 6, right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(16,5,37,0.7)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  docImageOverlayText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  docButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#FF0A6C',
  },
  docButtonText: {
    color: '#FFFFFF', fontSize: 12, fontWeight: '900',
  },
  docEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  docEmptyText: {
    fontSize: 12, fontWeight: '700', color: '#9CA3AF',
  },

  /* ── Permission pills ── */
  permList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  permPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FF0A6C',
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 999,
  },
  permPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },

  /* ── Bottom actions ──
     User asked for these two buttons to share a row on mobile too,
     not stack into a tall column. flexBasis 0 + flex 1 distributes
     the row evenly; the 140-px minWidth keeps each button readable
     and falls back to wrap only on the narrowest viewports. */
  actionsRow: {
    marginTop: 6,
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  managePermissionsButton: {
    flex: 1,
    flexBasis: 0,
    minWidth: 140,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#FF0A6C',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  deleteButton: {
    flex: 1,
    flexBasis: 0,
    minWidth: 140,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    textAlign: 'center',
  },

  /* ── Self-view hint ── */
  selfHintCard: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#FFF0F6',
    borderWidth: 1, borderColor: '#FFD1E3',
  },
  selfHintText: {
    flex: 1,
    color: '#100525',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },

  /* ── States ── */
  skeleton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 30,
    borderWidth: 1, borderColor: '#ECECF2',
    alignItems: 'center',
  },
  skeletonText: {
    fontSize: 14, fontWeight: '700', color: '#7A7A8C',
  },
});
