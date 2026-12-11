import { normalizeText } from './normalize.js';

/**
 * Removes numbers that give access to money or identity before the text is stored or sent to a model:
 * bank account details, card numbers and national identity numbers. Each is replaced by a marker that says
 * what was there, so a later rule can still see that the letter asked for it. Company registration numbers,
 * phone numbers, dates and amounts are left alone: the checks need them.
 */
export type RedactionKind = 'BANK_ACCOUNT' | 'CARD' | 'IBAN' | 'IFSC' | 'NATIONAL_ID' | 'ROUTING_NUMBER' | 'SORT_CODE';

export interface RedactionResult {
  text: string;
  /** How many of each kind were removed, sorted by kind. Never the values themselves. */
  redactions: { kind: RedactionKind; count: number }[];
}

const digitsOf = (value: string): string => value.replace(/\D/g, '');

function luhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

function ibanValid(compact: string): boolean {
  if (compact.length < 15 || compact.length > 34) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = char >= 'A' ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

// Verhoeff tables, for the check digit of an Aadhaar number.
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
export function verhoeff(digits: string): boolean {
  let check = 0;
  for (let index = 0; index < digits.length; index += 1) {
    const digit = Number(digits[digits.length - 1 - index]);
    check = (VERHOEFF_D[check] as number[])[(VERHOEFF_P[index % 8] as number[])[digit] as number] as number;
  }
  return check === 0;
}

// What may stand between a label ("account", "sort code") and its value:
// an optional short bracket, an optional "number"/"no."/"#", another bracket, an optional "is" / ":" / "=" / "-".
const TAIL = String.raw`(?:[ ]?\([^)\n]{0,12}\))?(?:[ ]{0,2}(?:number|num\.?|no\.?|nr\.?|#))?(?:[ ]?\([^)\n]{0,12}\))?(?:[ ]{0,2}(?:is|=|:|-|\|))?`;
// Then up to two spaces. A line break is allowed only after a colon or a "number" word: a PDF may wrap there, but
// "our key account" followed by a line of dates is not an account number.
const GAP = String.raw`(?:(?<=:|number|no\.?|#)[ ]?\n|[ ]{0,2})`;
const labelled = (label: string, value: string): RegExp =>
  new RegExp(String.raw`(\b(?:${label})(?![a-z])${TAIL}${GAP})(${value})`, 'gi');

/** How many groups starting at `at` form a card number: one run of 13-19 digits, 4-4-4-(1..7)[-3], or 4-6-(4|5). */
function cardGroupsAt(groups: string[], at: number): number {
  const length = (offset: number): number => groups[at + offset]?.length ?? 0;
  const valid = (count: number): boolean => luhn(groups.slice(at, at + count).join(''));
  if (length(0) >= 13 && length(0) <= 19) return valid(1) ? 1 : 0;
  if (length(0) !== 4) return 0;
  if (length(1) === 4 && length(2) === 4) {
    if (length(3) === 4 && length(4) === 3 && valid(5)) return 5;
    if (length(3) >= 1 && length(3) <= 7 && valid(4)) return 4;
  }
  if (length(1) === 6 && (length(2) === 5 || length(2) === 4) && valid(3)) return 3;
  return 0;
}

const YEARS_OR_DATE =
  /^(?:(?:19|20)\d{2}-(?:19|20)\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|(?:19|20)\d{2}[./-]\d{1,2}[./-]\d{1,2})$/;

/**
 * Works on normalized text and normalizes its input first, so it gives the same answer whoever calls it.
 * A PDF breaks lines wherever the page is full, so inside a number a line break counts as a space.
 */
export function redact(input: string): RedactionResult {
  const counts = new Map<RedactionKind, number>();
  const mark = (kind: RedactionKind): string => {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    return `[REDACTED:${kind}]`;
  };
  /** Replaces the captured value and keeps the words that introduced it. */
  const afterLabel =
    (kind: RedactionKind) =>
    (_whole: string, label: string): string =>
      label + mark(kind);

  let text = normalizeText(input);

  // IBAN: two letters, two check digits, then groups. The longest prefix that passes the mod-97 check is taken,
  // so a following word is not swallowed.
  text = text.replace(/\b[a-z]{2}\d{2}(?:[ \n-]?[a-z0-9]{4}){2,7}(?:[ \n-]?[a-z0-9]{1,3})?\b/gi, (candidate) => {
    const parts = candidate.split(/([ \n-])/); // groups at even positions, separators at odd ones
    for (let keep = parts.length; keep > 0; keep -= 2) {
      const compact = parts
        .slice(0, keep)
        .filter((_part, index) => index % 2 === 0)
        .join('')
        .toUpperCase();
      if (ibanValid(compact)) return mark('IBAN') + parts.slice(keep).join('');
    }
    return candidate;
  });

  // Numbers introduced by what they are. These run before the card rule: a long account number can pass a card check.
  // The value is the first run of digits (dots, slashes and dashes inside it included), however long. Further
  // space-separated groups belong to it only when the first group is short, as in "1234 5678 9012": a phone number
  // or a date after a full account number is left alone.
  text = text.replace(
    labelled(
      String.raw`bank account|account|acct\.?|acc\.?|a\/c\.?|ac\.?`,
      String.raw`\d(?:[./-]?\d)*(?:[ ]\d(?:[./-]?\d)*)*`,
    ),
    (whole: string, label: string, run: string) => {
      const groups = run.split(' ');
      const first = groups[0] as string;
      if (YEARS_OR_DATE.test(first)) return whole;
      let taken = 1;
      if (digitsOf(first).length < 6)
        while (taken < groups.length && digitsOf(groups[taken] as string).length <= digitsOf(first).length) taken += 1;
      if (digitsOf(groups.slice(0, taken).join('')).length < 6) return whole;
      return [label + mark('BANK_ACCOUNT'), ...groups.slice(taken)].join(' ');
    },
  );
  text = text.replace(
    labelled(String.raw`sort[ -]?code`, String.raw`\d{2}[ .-]?\d{2}[ .-]?\d{2}(?!\d)`),
    afterLabel('SORT_CODE'),
  );
  text = text.replace(
    labelled(String.raw`routing(?: transit)?|aba`, String.raw`\d{9}(?!\d)`),
    afterLabel('ROUTING_NUMBER'),
  );
  text = text.replace(
    labelled(String.raw`ssn|social security`, String.raw`\d{3}[ -]?\d{2}[ -]?\d{4}(?!\d)`),
    afterLabel('NATIONAL_ID'),
  );
  text = text.replace(labelled('passport', String.raw`(?=[a-z0-9]*\d)[a-z0-9]{6,9}\b`), afterLabel('NATIONAL_ID'));

  // Card: inside any run of digit groups, every stretch that is grouped like a card and passes the Luhn check.
  // Looking inside the run (not at the whole run) is what catches a card followed by its expiry, or two cards.
  text = text.replace(/\d(?:[ .\n-]?\d){12,}/g, (run) => {
    const groups = run.split(/[ .\n-]/);
    const separators = run.match(/[ .\n-]/g) ?? [];
    let out = '';
    let at = 0;
    while (at < groups.length) {
      const count = cardGroupsAt(groups, at);
      out += count > 0 ? mark('CARD') : (groups[at] as string);
      at += Math.max(count, 1);
      if (at < groups.length) out += separators[at - 1] as string;
    }
    return out;
  });

  // Indian bank branch code.
  text = text.replace(/\b[a-z]{4}0[a-z0-9]{6}\b/gi, () => mark('IFSC'));

  // National identity numbers recognisable by shape alone.
  text = text.replace(/(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, () => mark('NATIONAL_ID'));
  text = text.replace(/\b[a-z]{2}[ \n]?\d{2}[ \n]?\d{2}[ \n]?\d{2}[ \n]?[a-d]\b/gi, () => mark('NATIONAL_ID'));
  text = text.replace(/\b[a-z]{3}[abcfghjlpt][a-z]\d{4}[a-z]\b/gi, () => mark('NATIONAL_ID'));
  // Aadhaar: twelve digits, check digit by Verhoeff. Not after a "+": that is a phone number with a country code.
  text = text.replace(/(?<![+\d]|\d[ -])[2-9]\d{3}[ \n-]?\d{4}[ \n-]?\d{4}(?![ -]?\d)/g, (candidate) =>
    verhoeff(digitsOf(candidate)) ? mark('NATIONAL_ID') : candidate,
  );

  const redactions = [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
  return { text, redactions };
}
