/**
 * Validation helpers for sign-up forms.
 *
 * Each helper returns either `null` (the value is fine) or a short, user-
 * friendly error message that goes straight into the alert popup.
 *
 * Email is intentionally permissive — any well-formed address from any
 * domain (including .edu.al, .co.uk, tempmail.org, .museum) is accepted.
 * SMTP delivery is the real test: if the inbox doesn't exist, the
 * confirmation email never arrives and the user can't proceed.
 */

export function isValidEmail(email: string): boolean {
  return checkEmail(email) === null;
}

export function checkEmail(email: string): string | null {
  if (!email || !email.trim()) return 'Please enter your email address.';
  const trimmed = email.trim();
  if (trimmed.length < 5) return 'That email looks too short.';
  if (/\s/.test(trimmed)) return 'Email cannot contain spaces.';
  const at = trimmed.indexOf('@');
  if (at <= 0) return 'Email needs something before the @.';
  if (at === trimmed.length - 1) return 'Email needs a domain after the @.';
  if (trimmed.indexOf('@', at + 1) !== -1) return 'Email cannot have more than one @.';
  const domain = trimmed.slice(at + 1);
  if (!domain.includes('.')) return 'Email domain needs a dot, e.g. gmail.com.';
  if (domain.startsWith('.') || domain.endsWith('.')) return 'Email domain has a stray dot.';
  if (domain.length < 3) return 'Email domain looks too short.';
  return null;
}

/**
 * Password rules per project spec:
 *   - 8+ characters
 *   - at least one uppercase letter
 *   - at least one special character
 *   - no spaces (defensive — most users type spaces by accident)
 */
const SPECIAL_CHARS = /[!@#$%^&*(),.?":{}|<>\[\]\\\/+=_\-`~;']/;

export function checkPassword(password: string): string | null {
  if (!password) return 'Please choose a password.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 72) return 'Password is too long (max 72 characters).';
  if (!/[A-Z]/.test(password)) return 'Password must include at least 1 uppercase letter.';
  if (!SPECIAL_CHARS.test(password)) return 'Password must include at least 1 special character (! @ # $ % …).';
  if (/\s/.test(password)) return 'Password cannot contain spaces.';
  return null;
}

/**
 * Names: a SINGLE word (no spaces). Per project spec, only one first name and
 * one last name are accepted — no middle names or multi-word last names like
 * "de la Cruz". Lets through letters from any script (Unicode), apostrophes,
 * hyphens and dots (so `O'Brien`, `Jean-Luc`, and `H.` all work).
 */
export function checkName(value: string, label = 'Name'): string | null {
  if (!value || !value.trim()) return `${label} is required.`;
  const v = value.trim();
  if (v.length < 2) return `${label} must be at least 2 characters.`;
  if (v.length > 60) return `${label} is too long (max 60 characters).`;
  if (/\s/.test(v)) {
    return `${label} must be a single word — no spaces. Use only one first name (or last name).`;
  }
  if (!/^[\p{L}\p{M}'\-.]+$/u.test(v)) {
    return `${label} can only contain letters, apostrophes and hyphens.`;
  }
  return null;
}

/**
 * Business / organization name: letters, digits, spaces, common punctuation.
 * (Spaces ALLOWED here, unlike personal first/last names — businesses
 * routinely have multi-word names.)
 */
export function checkBusinessName(value: string): string | null {
  if (!value || !value.trim()) return 'Business name is required.';
  const v = value.trim();
  if (v.length < 2) return 'Business name must be at least 2 characters.';
  if (v.length > 120) return 'Business name is too long (max 120 characters).';
  return null;
}

/**
 * Phone numbers per project spec:
 *   - international format with country code (starts with +)
 *   - max 15 digits total (E.164 spec)
 *   - input may contain spaces / dashes / parens — they're stripped on
 *     storage by `normalizePhone()` so the DB always holds the canonical
 *     "+<country><number>" form.
 *
 * Example accepted: "+355 67 234 5678", "+39 333 1234567", "+1 (415) 555-1234"
 */
export function checkPhone(value: string, optional = true): string | null {
  if (!value || !value.trim()) return optional ? null : 'Phone number is required.';
  const v = value.trim();
  if (!v.startsWith('+')) {
    return 'Phone must start with the country code (e.g. +355, +39, +1).';
  }
  if (!/^[+\d\s().\-]+$/.test(v)) {
    return 'Phone can only contain digits, spaces, +, -, (, ).';
  }
  const digits = v.replace(/\D/g, '');
  if (digits.length < 7) return 'Phone number is too short.';
  if (digits.length > 15) return 'Phone number is too long (max 15 digits).';
  return null;
}

/**
 * Strip every character except digits and the leading +. Always run
 * before sending the phone to the backend so storage is canonical.
 *
 *   normalizePhone("+355 67 234 5678") === "+355672345678"
 *   normalizePhone("(+39) 333-1234567") === "+393331234567"
 */
export function normalizePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Keep ONE leading + (if present), drop everything non-digit afterwards.
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  return (hasPlus ? '+' : '') + digits;
}

/**
 * City / country / address: free text but reject obvious junk and
 * over-long inputs.
 */
export function checkAddressLine(value: string, label = 'Field'): string | null {
  if (!value || !value.trim()) return `${label} is required.`;
  const v = value.trim();
  if (v.length < 2) return `${label} must be at least 2 characters.`;
  if (v.length > 200) return `${label} is too long.`;
  return null;
}

/**
 * Postal code:
 *   - When the user's country is "Albania" / "Shqipëria" / "AL", we enforce
 *     exactly 4 digits (Albanian post code spec).
 *   - Otherwise: lenient — accept any alphanumeric / space / hyphen,
 *     length 2–12. Real validation per country is too varied to bake in.
 */
export function checkPostalCode(value: string, country?: string | null): string | null {
  if (!value || !value.trim()) return 'Postal code is required.';
  const v = value.trim();
  const isAlbania = isAlbaniaCountry(country);

  if (isAlbania) {
    if (!/^\d{4}$/.test(v)) {
      return 'Albanian postal code must be exactly 4 digits (e.g. 1001).';
    }
    return null;
  }

  // Lenient default for every other country.
  if (!/^[\p{L}\p{N} \-]+$/u.test(v)) {
    return 'Postal code can only contain letters, digits, spaces and hyphens.';
  }
  if (v.length < 2 || v.length > 12) return 'Postal code length looks wrong.';
  return null;
}

function isAlbaniaCountry(country?: string | null): boolean {
  if (!country) return false;
  const c = country.trim().toLowerCase();
  return c === 'albania' || c === 'shqiperi' || c === 'shqipëri'
      || c === 'shqipëria' || c === 'shqiperia' || c === 'al';
}

/**
 * URL: optional scheme, must look like host.tld plus optional path.
 * Returns null when blank (URL fields are optional).
 */
export function checkOptionalUrl(value: string, label = 'URL'): string | null {
  if (!value || !value.trim()) return null;
  const v = value.trim();
  const urlLike = /^(https?:\/\/)?[\w.\-]+\.[A-Za-z]{2,}(\/.*)?$/i;
  if (!urlLike.test(v)) return `${label} doesn't look like a valid URL.`;
  if (v.length > 500) return `${label} is too long.`;
  return null;
}

/**
 * Year between minYear and (currentYear + 10). The 10-year forward
 * window lets a student enter a future graduation year (e.g. enrolled
 * 2024, graduating 2027) without the validator complaining.
 *
 * Pass `required = true` so an empty value fails with a clean
 * "${label} is required." instead of being silently accepted. Default
 * stays `false` so every existing caller keeps its previous behaviour;
 * only the student-signup enrolment + graduation year fields opt in.
 */
export function checkYear(
  value: string,
  label = 'Year',
  minYear = 1800,
  required = false,
): string | null {
  if (!value || !value.trim()) return required ? `${label} is required.` : null;
  const n = Number(value);
  const now = new Date().getFullYear();
  if (!Number.isInteger(n)) return `${label} must be a whole number.`;
  if (n < minYear || n > now + 10) {
    return `${label} must be between ${minYear} and ${now + 10}.`;
  }
  return null;
}

/**
 * Date of birth: accepts EITHER DD/MM/YYYY (what the signup form types) OR
 * YYYY-MM-DD (what the backend returns when reloading a saved profile —
 * Java's LocalDate serialises to ISO). Returns the same age/range rules.
 *
 * Returning the date in canonical YYYY-MM-DD is the caller's job —
 * `dobToIso(value)` below does that.
 */
export function checkDateOfBirth(value: string, optional = true): string | null {
  if (!value || !value.trim()) return optional ? null : 'Date of birth is required.';
  const v = value.trim();
  let day: number, month: number, year: number;
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (dmy) {
    day = Number(dmy[1]); month = Number(dmy[2]); year = Number(dmy[3]);
  } else if (iso) {
    year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
  } else {
    return 'Date of birth must be DD/MM/YYYY (e.g. 31/12/2000).';
  }
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return 'Date of birth is not a valid date.';
  }
  const today = new Date();
  if (d > today) return 'Date of birth cannot be in the future.';
  let age = today.getFullYear() - d.getFullYear();
  const m2 = today.getMonth() - d.getMonth();
  if (m2 < 0 || (m2 === 0 && today.getDate() < d.getDate())) age--;
  if (age < 18) return 'You must be at least 18 to use SkillBridge.';
  if (age > 110) return 'Date of birth looks wrong.';
  return null;
}

/**
 * Normalize a DOB to YYYY-MM-DD for the backend (Java LocalDate). Accepts
 * DD/MM/YYYY or YYYY-MM-DD. Returns null when the input is empty or
 * malformed — caller can decide whether that's an error.
 */
export function dobToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = String(value).trim();
  if (!v) return null;
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (iso) return v;
  return null;
}

/** Years of work experience: integer, 0–60. */
export function checkWorkExperience(value: string): string | null {
  if (!value || !value.trim()) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 60) {
    return 'Work experience must be a whole number between 0 and 60.';
  }
  return null;
}

/**
 * Run a list of (value, validator) pairs and return the FIRST error
 * message, or null if everything checks out. Lets a screen submit just
 * one alert at a time without a giant if/else ladder.
 */
export function firstError(checks: (string | null)[]): string | null {
  for (const c of checks) if (c) return c;
  return null;
}

/**
 * Auto-capitalize a personal name as the user types: the FIRST letter
 * of every whitespace-delimited word becomes uppercase, the rest stay
 * lowercase. Apostrophes and hyphens also bump the next letter to
 * uppercase so "o'brien" → "O'Brien" and "jean-luc" → "Jean-Luc".
 *
 * Wrapped through onChangeText on every name / surname TextInput so
 * the value is normalised live without nagging the user later.
 * Pure-string in / pure-string out — safe for both web and native.
 */
export function capitalizeName(value: string): string {
  if (!value) return value;
  // Walk character-by-character: any letter that follows a non-letter
  // boundary (start of string, whitespace, apostrophe, hyphen, dot) is
  // upper-cased; everything else is lower-cased.
  let out = '';
  let capitalizeNext = true;
  for (const ch of value) {
    if (/\s/.test(ch) || ch === "'" || ch === '-' || ch === '.') {
      out += ch;
      capitalizeNext = true;
      continue;
    }
    if (capitalizeNext) {
      out += ch.toLocaleUpperCase();
      capitalizeNext = false;
    } else {
      out += ch.toLocaleLowerCase();
    }
  }
  return out;
}
