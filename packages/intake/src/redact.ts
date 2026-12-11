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

// What may stand between a label ("account", "sort code") and its value: an optional short bracket, an optional
// "number"/"no."/"#", another bracket, an optional "is", and one or two of ":", "=", "-", "|" (":-" is common in India).
const NUMBER_WORD = String.raw`(?:number|num\.?|no\.?|nr\.?|#)`;
const BRACKET = String.raw`(?:[ ]?\([^)\n]{0,12}\))?`;
const SEPARATOR = String.raw`(?:[ ]{0,2}is)?(?:[ ]{0,2}[:=|-]{1,2})?`;
const TAIL = String.raw`${BRACKET}(?:[ ]{0,2}${NUMBER_WORD})?${BRACKET}${SEPARATOR}`;
/** For a label too short to trust alone ("ac", "acc"): a number word or a colon must follow it. */
const TAIL_REQUIRED = String.raw`${BRACKET}(?:[ ]{0,2}${NUMBER_WORD}${BRACKET}${SEPARATOR}|[ ]{0,2}[:=]-?)`;
// Then up to two spaces or one line break: a table cell is its own line, and a PDF may wrap after the label.
const GAP = String.raw`(?:[ ]{0,2}|[ ]?\n)`;
const labelled = (label: string, value: string, tail = TAIL): RegExp =>
  new RegExp(String.raw`(\b(?:${label})(?![a-z])${tail}${GAP})(${value})`, 'gi');
/** The label ended in a number word or a separator: what follows is certainly meant as its value. */
const STRONG_LABEL = /(?:number|num\.?|no\.?|nr\.?|#|is|[:=|-])[ ]?\n?[ ]{0,2}$/i;

// Card numbers start with one of a few prefixes. A row of years (19xx, 20xx) or round amounts does not.
const CARD_PREFIX = /^(?:4|5[0-8]|2(?:2[2-9]|[3-6]|7[0-2])|3[04-8]|6|8[12])/;

/** How many groups starting at `at` form a card number: one run of 13-19 digits, 4-4-4-(1..7)[-3], or 4-6-(4|5). */
function cardGroupsAt(groups: string[], at: number): number {
  const length = (offset: number): number => groups[at + offset]?.length ?? 0;
  const valid = (count: number): boolean => {
    const taken = groups.slice(at, at + count);
    // Round amounts in a row ("2500 2500 3000 3000") can pass the check by chance; no real card looks like that.
    if (count > 1 && taken.every((group) => group.endsWith('00'))) return false;
    const digits = taken.join('');
    return CARD_PREFIX.test(digits) && luhn(digits);
  };
  if (length(0) >= 13 && length(0) <= 19) return valid(1) ? 1 : 0;
  if (length(0) !== 4) return 0;
  if (length(1) === 4 && length(2) === 4) {
    if (length(3) === 4 && length(4) === 3 && valid(5)) return 5;
    if (length(3) >= 1 && length(3) <= 7 && valid(4)) return 4;
  }
  if (length(1) === 6 && (length(2) === 5 || length(2) === 4) && valid(3)) return 3;
  return 0;
}

const YEAR = String.raw`(?:19|20)\d{2}`;
/** A year, a range of years, a month and year, or a date: what often follows the word "account" in a resume. */
const YEARS_OR_DATE = new RegExp(
  String.raw`^(?:${YEAR}|${YEAR}-(?:${YEAR}|\d{2})|\d{1,2}[./-]${YEAR}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|${YEAR}[./-]\d{1,2}[./-]\d{1,2})$`,
);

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
  // The value is the first run of digits (dots, slashes and dashes inside it included), however long. When that
  // run is short, the groups after it belong to the number too, as in "1234 5678 9012" or "12 345678 90". A date
  // or a phone number after a full account number is left alone, and so is a year or a date right after the label.
  const account = (whole: string, label: string, run: string): string => {
    const groups = run.split(' ');
    const size = (group: string | undefined): number => digitsOf(group ?? '').length;
    if (groups.every((group) => YEARS_OR_DATE.test(group))) return whole;
    if (YEARS_OR_DATE.test(groups[0] as string) && size(groups[0]) !== 4) return whole;
    const strong = STRONG_LABEL.test(label);
    let taken = 1;
    let total = size(groups[0]);
    let widest = total;
    if (total < 6) {
      while (taken < groups.length) {
        const next = groups[taken] as string;
        const fits = size(next) <= widest || (strong && total < 6);
        if (!fits || (size(next) > 4 && YEARS_OR_DATE.test(next))) break;
        total += size(next);
        widest = Math.max(widest, size(next));
        taken += 1;
      }
    }
    if (total < 6) return whole;
    return [label + mark('BANK_ACCOUNT'), ...groups.slice(taken)].join(' ');
  };
  const accountValue = String.raw`\d(?:[./-]?\d)*(?:[ ]\d(?:[./-]?\d)*)*`;
  text = text.replace(labelled(String.raw`bank account|account|acct\.?|a\/c\.?`, accountValue), account);
  text = text.replace(labelled(String.raw`acc\.?|ac\.?`, accountValue, TAIL_REQUIRED), account);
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
  // After their label these are taken in any letter case. Without a label only the upper-case shapes below count.
  text = text.replace(
    labelled(String.raw`ni|nino|national insurance`, String.raw`[a-z]{2}[ ]?(?:\d[ ]?){6}[a-d]\b`),
    afterLabel('NATIONAL_ID'),
  );
  text = text.replace(labelled(String.raw`pan(?: card)?`, String.raw`[a-z]{5}\d{4}[a-z]\b`), afterLabel('NATIONAL_ID'));
  text = text.replace(labelled(String.raw`ifsc(?: code)?`, String.raw`[a-z]{4}0[a-z0-9]{6}\b`), afterLabel('IFSC'));
  text = text.replace(
    labelled(String.raw`aadhaar|aadhar|uid`, String.raw`\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)`),
    afterLabel('NATIONAL_ID'),
  );

  // Card: inside any run of digit groups, every stretch that is grouped like a card, starts like one and passes
  // the Luhn check. Looking inside the run (not at the whole run) catches a card followed by its expiry, or two
  // cards. Not after a "+": that is a phone number with a country code.
  text = text.replace(/(?<![+\d])\d(?:[ .\n-]?\d){12,}/g, (run) => {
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
  text = text.replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, () => mark('IFSC'));

  // National identity numbers recognisable by shape alone.
  text = text.replace(/(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, () => mark('NATIONAL_ID'));
  // UK National Insurance number: the prefixes HMRC issues (which rules out "TO", "OF", "ID" and the like), and
  // "QQ", the prefix HMRC uses in its own examples.
  text = text.replace(
    /\b(?:QQ|[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z])[ \n]?(?:\d{2}[ \n]?\d{2}[ \n]?\d{2}|\d{3}[ \n]?\d{3})[ \n]?[A-D]\b/g,
    () => mark('NATIONAL_ID'),
  );
  text = text.replace(/\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/g, () => mark('NATIONAL_ID'));
  // Aadhaar: twelve digits, check digit by Verhoeff. Not after a "+" (a phone number with a country code), and
  // not three years in a row.
  text = text.replace(/(?<![+\d]|\+\d{1,3}[ -])[2-9]\d{3}([ \n-]?)\d{4}\1\d{4}(?!\d)/g, (candidate) => {
    const groups = candidate.split(/[ \n-]/);
    if (groups.length === 3 && groups.every((group) => /^(?:19|20)\d{2}$/.test(group))) return candidate;
    return verhoeff(digitsOf(candidate)) ? mark('NATIONAL_ID') : candidate;
  });

  const redactions = [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
  return { text, redactions };
}
