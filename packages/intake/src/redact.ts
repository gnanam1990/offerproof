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

// A PDF breaks a line wherever the page is full and a table cell is its own line, so everywhere a space may
// stand in a label or a value, one line break may stand too.
//
// What may stand between a label ("account", "sort code") and its value: an optional short bracket, an optional
// "number"/"no."/"#", another bracket, an optional "is", and a separator: one or two of ":", "=", "-", "|"
// (":-" is common in India) or a row of dots.
const NUMBER_WORD = String.raw`(?:number|num\.?|no\.?|nr\.?|#)`;
const BRACKET = String.raw`(?:[ \n]?\([^)\n]{0,12}\))?`;
const SEPARATOR = String.raw`(?:[ \n]{0,2}is)?(?:[ \n]{0,2}(?:\.{2,}|[:=|-]{1,2}(?:[ \n]-)?))?`;
const TAIL = String.raw`${BRACKET}(?:[ \n]{0,2}${NUMBER_WORD})?${BRACKET}${SEPARATOR}`;
/** For a label too short to trust alone ("ac", "acc"): a number word or a colon must follow it. */
const TAIL_REQUIRED = String.raw`${BRACKET}(?:[ \n]{0,2}${NUMBER_WORD}${BRACKET}${SEPARATOR}|[ \n]{0,2}[:=]-?)`;
const GAP = String.raw`[ \n]{0,2}`;
const labelled = (label: string, value: string, tail = TAIL): RegExp =>
  new RegExp(String.raw`(\b(?:${label})(?![a-z])${tail}${GAP})(${value})`, 'gi');
/** The label carries a number word: what follows is a number even if it looks like a year or a date. */
const NUMBER_LABEL =
  /(?:number|num\.?|no\.?|nr\.?|#)[ \n]{0,2}(?:\([^)\n]{0,12}\))?[ \n]{0,2}(?:is)?[ \n]{0,2}(?:\.{2,}|[:=|-]{1,2}(?:[ \n]-)?)?[ \n]{0,2}$/i;
/** The label ended in a number word or a separator: what follows is certainly meant as its value. */
const STRONG_LABEL = /(?:number|num\.?|no\.?|nr\.?|#|is|[:=|-]|\.\.)[ \n]{0,2}$/i;

// Card numbers start with one of a few prefixes. A row of years (19xx, 20xx) or small amounts does not.
// Visa 4; Mastercard and Maestro 50-58, 2221-2720; Mir 2200-2204; Amex, Diners, JCB 30, 34-39; Discover,
// UnionPay, RuPay 6, 81, 82; UzCard 86; Troy and Humo 97, 98.
const CARD_PREFIX = /^(?:4|5[0-8]|2(?:20[0-4]|2[2-9]|[3-6]|7[0-2])|3[04-9]|6|8[126]|9[78])/;

/** How many groups starting at `at` form a card number: one run of 13-19 digits, 4-4-4-(1..7)[-3], or 4-6-(4|5). */
function cardGroupsAt(groups: string[], at: number, table: boolean): number {
  const length = (offset: number): number => groups[at + offset]?.length ?? 0;
  const valid = (count: number): boolean => {
    const taken = groups.slice(at, at + count);
    // Round amounts can pass the check by chance. Four groups that all end in "00" are amounts; in a longer row
    // of four-digit groups (a table), groups that all end in "0" are.
    if (count > 1 && taken.every((group) => group.endsWith(table ? '0' : '00'))) return false;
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

/** IBAN length by country, so a year or a reference after the number is not taken as part of it. */
const IBAN_LENGTH: Record<string, number> = {
  AD: 24,
  AE: 23,
  AT: 20,
  BE: 16,
  BG: 22,
  CH: 21,
  CY: 28,
  CZ: 24,
  DE: 22,
  DK: 18,
  EE: 20,
  ES: 24,
  FI: 18,
  FR: 27,
  GB: 22,
  GR: 27,
  HR: 21,
  HU: 28,
  IE: 22,
  IS: 26,
  IT: 27,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  MC: 27,
  MT: 31,
  NL: 18,
  NO: 15,
  PL: 28,
  PT: 25,
  QA: 29,
  RO: 24,
  SA: 24,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  TR: 26,
};

const YEAR = String.raw`(?:19|20)\d{2}`;
const YEARS = new RegExp(String.raw`^(?:${YEAR}|${YEAR}-(?:${YEAR}|\d{2})|\d{1,2}[./-]${YEAR})$`);
const IS_YEAR = new RegExp(`^${YEAR}$`);
/** A year, a range of years, a month and year, or a real date: what often follows the word "account" in a resume. */
function yearsOrDate(group: string): boolean {
  if (YEARS.test(group)) return true;
  const parts = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$/.exec(group);
  if (!parts) return false;
  const [a, b, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const dayAndMonth = (x: number, y: number): boolean =>
    x >= 1 && y >= 1 && ((x <= 31 && y <= 12) || (x <= 12 && y <= 31));
  // 01/02/2026 or 01-02-26, and 2026-02-01. "20-32-06" is a sort code: no month has 20 or 32 as its number.
  return IS_YEAR.test(parts[1] as string) ? dayAndMonth(b, c) && b <= 12 : dayAndMonth(a, b);
}

/**
 * Works on normalized text and normalizes its input first, so it gives the same answer whoever calls it.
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
  // so a following word is not swallowed. When nothing passes, only the first group is stepped over, so a word
  // like "FY26" before a real IBAN does not hide it; what follows a hit is scanned again too.
  {
    const run = /\b[a-z]{2}\d{2}(?:(?:-\n|[ \n-])?[a-z0-9]{4}){2,7}(?:(?:-\n|[ \n-])?[a-z0-9]{1,3})?\b/gi;
    let out = '';
    let at = 0;
    for (;;) {
      run.lastIndex = at;
      const found = run.exec(text);
      if (!found) break;
      const parts = found[0].split(/(-\n|[ \n-])/); // groups at even positions, separators at odd ones
      let end = found.index + (parts[0] as string).length;
      let hit = false;
      for (let keep = parts.length; keep > 0 && !hit; keep -= 2) {
        const compact = parts
          .slice(0, keep)
          .filter((_part, index) => index % 2 === 0)
          .join('')
          .toUpperCase();
        const length = IBAN_LENGTH[compact.slice(0, 2)];
        if (length !== undefined && compact.length !== length) continue;
        if (!ibanValid(compact)) continue;
        hit = true;
        end = found.index + parts.slice(0, keep).join('').length;
      }
      out += text.slice(at, hit ? found.index : end) + (hit ? mark('IBAN') : '');
      at = end;
    }
    text = out + text.slice(at);
  }

  // Numbers introduced by what they are. These run before the card rule: a long account number can pass a card check.
  // The value is the first run of digits (dots, slashes and dashes inside it included), however long, and the
  // groups after it that belong to it: short groups after a short one ("1234 5678 9012", "12 345678 90"), and
  // long groups after a long one ("203206 13579246"). A date or a phone number after the number is left alone.
  // After the bare word "account", with no "number" or ":" to say a number follows, years and dates are left too.
  const account = (whole: string, label: string, run: string, offset: number, all: string): string => {
    // Groups at even positions, separators at odd ones. A line break after a hyphen is inside a group.
    const parts = run.split(/( |(?<!-)\n)/);
    const groups = parts.filter((_part, index) => index % 2 === 0);
    const size = (group: string | undefined): number => digitsOf(group ?? '').length;
    const strong = STRONG_LABEL.test(label);
    const numbered = NUMBER_LABEL.test(label);
    const digitsFrom = (at: number): number => groups.slice(at).reduce((sum, group) => sum + size(group), 0);
    // "Key account 2019-2023", "Account: 2019-06-01", "Account 2019 2020 2021". Not when the label says "number",
    // and not when a number follows: "Account 01-10-01 12345678" and "Account: 2012 3456 7890" are bank details.
    if (!numbered && yearsOrDate(groups[0] as string) && (groups.every(yearsOrDate) || digitsFrom(1) < 6)) return whole;
    const after = all[offset + whole.length];
    const digitsOnlyLine = (from: number): boolean => {
      for (let at = from + 1; at < groups.length; at += 1) if (parts[at * 2 - 1] === '\n') return true;
      return after === undefined || after === '\n';
    };
    let taken = 1;
    let total = size(groups[0]);
    let widest = total;
    let crossed = false;
    const startedShort = total < 6;
    const grouped = digitsFrom(1) >= 6;
    while (taken < groups.length) {
      const next = groups[taken] as string;
      if (total + size(next) > 34) break; // no account number is longer than an IBAN
      if (parts[taken * 2 - 1] === '\n') {
        // A number may wrap onto the next line. Before it is complete that is always allowed. After that the
        // rest must be all there is on that line, or the number must already be in groups (and the label say
        // "number" or the groups be short) with three or more digits coming: "4 January" is not part of it.
        // An amount on the next line ("125,000 per annum") is not the rest of the number.
        // Only once the number is complete, and only when what follows reads as an amount: "125,000".
        const rest = all.slice(offset + whole.length, offset + whole.length + 5);
        if (total >= 6 && taken === groups.length - 1 && size(next) <= 3 && /^,\d{2,3}(?!\d)/.test(rest)) break;
        // A further wrap in a column: one group per line, or lines as full as the first one.
        let lineStart = taken - 1;
        while (lineStart > 0 && parts[lineStart * 2 - 1] !== '\n') lineStart -= 1;
        let firstLine = 1;
        while (firstLine < groups.length && parts[firstLine * 2 - 1] !== '\n') firstLine += 1;
        const fullLines = lineStart > 0 && firstLine >= 2 && taken - lineStart >= firstLine;
        const column = (parts[1] === '\n' || fullLines) && digitsOnlyLine(taken) && size(next) <= widest;
        const more = total < 6 || (startedShort && column);
        const wraps = more || digitsOnlyLine(taken) || ((numbered || startedShort) && taken >= 2 && size(next) >= 3);
        // A second wrap only while the number is still incomplete, or in a column one group wide.
        if (!wraps || (crossed && !more)) break;
        crossed = true;
      }
      const fits = startedShort
        ? size(next) <= widest || (strong && total < 6)
        : // After a full number: another long group, or the rest of a grouped number. Not a phone number ("020 ...").
          size(next) >= 6 || (!next.startsWith('0') && (numbered || grouped));
      if (!fits || (size(next) > 4 && yearsOrDate(next))) break;
      total += size(next);
      widest = Math.max(widest, size(next));
      taken += 1;
    }
    if (total < 6) return whole;
    return label + mark('BANK_ACCOUNT') + parts.slice(taken * 2 - 1).join('');
  };
  const accountValue = String.raw`\d(?:(?:-\n|[./-])?\d)*(?:[ \n]\d(?:(?:-\n|[./-])?\d)*)*`;
  text = text.replace(labelled(String.raw`bank[ \n]account|account|acct\.?|a\/c\.?`, accountValue), account);
  text = text.replace(labelled(String.raw`acc\.?|ac\.?`, accountValue, TAIL_REQUIRED), account);
  text = text.replace(
    labelled(String.raw`sort[ \n-]?code`, String.raw`\d{2}[ .\n-]{0,2}\d{2}[ .\n-]{0,2}\d{2}(?!\d)`),
    afterLabel('SORT_CODE'),
  );
  text = text.replace(
    labelled(String.raw`routing(?:[ \n]transit)?|aba`, String.raw`\d{9}(?!\d)`),
    afterLabel('ROUTING_NUMBER'),
  );
  text = text.replace(
    labelled(String.raw`ssn|social[ \n]security`, String.raw`\d{3}[ \n-]{0,2}\d{2}[ \n-]{0,2}\d{4}(?!\d)`),
    afterLabel('NATIONAL_ID'),
  );
  text = text.replace(labelled('passport', String.raw`(?=[a-z0-9]*\d)[a-z0-9]{6,9}\b`), afterLabel('NATIONAL_ID'));
  text = text.replace(
    labelled(
      String.raw`nino|national[ \n]insurance|ni(?=[ \n]{0,2}${NUMBER_WORD})`,
      String.raw`[a-z]{2}[ \n]?(?:\d[ \n]?){6}[a-d]\b`,
    ),
    afterLabel('NATIONAL_ID'),
  );
  text = text.replace(
    labelled(String.raw`pan(?:[ \n]card)?`, String.raw`[a-z]{5}\d{4}[a-z]\b`),
    afterLabel('NATIONAL_ID'),
  );
  text = text.replace(labelled(String.raw`ifsc(?:[ \n]code)?`, String.raw`[a-z]{4}0[a-z0-9]{6}\b`), afterLabel('IFSC'));
  text = text.replace(
    labelled(
      String.raw`(?:aadhaar|aadhar|adhaar)(?:[ \n](?:card|id))?|uid`,
      String.raw`\d{4}[ \n-]{0,2}\d{4}[ \n-]{0,2}\d{4}(?!\d)`,
    ),
    afterLabel('NATIONAL_ID'),
  );

  // Card: inside any run of digit groups, every stretch that is grouped like a card, starts like one and passes
  // the Luhn check. Looking inside the run (not at the whole run) catches a card followed by its expiry, or two
  // cards. Not after a "+": that is a phone number with a country code.
  text = text.replace(/(?<![+\d])\d(?:(?:-\n|[ .\n-])?\d){12,}/g, (run) => {
    const groups = run.split(/-\n|[ .\n-]/);
    const separators = run.match(/-\n|[ .\n-]/g) ?? [];
    // A table of amounts: six or more four-digit groups. A card with a year or a CVV beside it is not one.
    const table = groups.length >= 6 && groups.every((group) => group.length === 4);
    let out = '';
    let at = 0;
    while (at < groups.length) {
      const count = cardGroupsAt(groups, at, table);
      out += count > 0 ? mark('CARD') : (groups[at] as string);
      at += Math.max(count, 1);
      if (at < groups.length) out += separators[at - 1] as string;
    }
    return out;
  });

  // Indian bank branch code and tax number (PAN), in any letter case.
  text = text.replace(/\b[a-z]{4}0[a-z0-9]{6}\b/gi, () => mark('IFSC'));
  text = text.replace(/\b[a-z]{3}[abcfghjlpt][a-z]\d{4}[a-z]\b/gi, () => mark('NATIONAL_ID'));

  // US social security number written with its dashes.
  text = text.replace(/(?<![\d-])\d{3}-\n?\d{2}-\n?\d{4}(?![\d-])/g, () => mark('NATIONAL_ID'));
  // UK National Insurance number: the prefixes HMRC issues (which rules out "to", "of", "id" and the like), and
  // "QQ", the prefix HMRC uses in its own examples.
  text = text.replace(
    /\b(?:qq|[a-ceghj-pr-tw-z][a-ceghj-npr-tw-z])[ \n]?(?:\d{2}[ \n]?\d{2}[ \n]?\d{2}|\d{3}[ \n]?\d{3})[ \n]?[a-d]\b/gi,
    () => mark('NATIONAL_ID'),
  );
  // Aadhaar without a label: twelve digits, unbroken or 4-4-4, check digit by Verhoeff. Not after a "+" (a phone
  // number with a country code), not three years, and not three round amounts. In a longer row of four-digit
  // groups every three in a row are tried, from the left, so a number next to a year or a PIN is still found.
  const aadhaar = (digits: string): boolean => /^[2-9]/.test(digits) && verhoeff(digits);
  text = text.replace(/(?<![+\d])\d{12}(?!\d)/g, (candidate) => (aadhaar(candidate) ? mark('NATIONAL_ID') : candidate));
  text = text.replace(
    /(?<![+\d]|(?<!\d)\d{4}[ \n-]|\+\d{1,3}[ -])\d{4}(?:(?:-\n|[ \n-])\d{4}){2,}(?!\d|[ \n-]\d{4}(?!\d))/g,
    (run) => {
      const parts = run.split(/(-\n|[ \n-])/);
      const groups = parts.filter((_part, index) => index % 2 === 0);
      const triple = (at: number): boolean => {
        const three = groups.slice(at, at + 3);
        if (three.every((group) => IS_YEAR.test(group))) return false;
        // Round amounts in a row of five or more. A number standing alone is checked even if it looks round.
        if (groups.length >= 5 && three.every((group) => group.endsWith('0'))) return false;
        return aadhaar(three.join(''));
      };
      let out = '';
      for (let at = 0; at < groups.length;) {
        const step = at + 3 <= groups.length && triple(at) ? 3 : 1;
        out += step === 3 ? mark('NATIONAL_ID') : (groups[at] as string);
        at += step;
        if (at < groups.length) out += parts[at * 2 - 1] as string;
      }
      return out;
    },
  );

  // After the word "card" any 13 to 19 digits that pass the check are a card, however grouped and however round.
  // This runs last, on what the other rules left, so that a second pass finds nothing new.
  text = text.replace(
    labelled(String.raw`(?:credit|debit)?[ \n]?card`, String.raw`\d(?:(?:-\n|[ .\n-])?\d){12,40}(?!\d)`),
    (whole: string, label: string, value: string) => {
      // An expiry or a security code may follow the number: every stretch that ends where a group ends is tried.
      const parts = value.split(/(-\n|[ .\n-])/);
      for (let keep = parts.length; keep > 0; keep -= 2) {
        const digits = parts
          .slice(0, keep)
          .filter((_part, index) => index % 2 === 0)
          .join('');
        if (digits.length >= 13 && digits.length <= 19 && luhn(digits))
          return label + mark('CARD') + parts.slice(keep).join('');
      }
      return whole;
    },
  );

  const redactions = [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
  return { text, redactions };
}
