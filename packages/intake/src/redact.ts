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

const LABEL = String.raw`(?:\s*(?:number|num\.?|no\.?|#))?\s*[:#-]?\s*`;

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

  let text = input;

  // IBAN: two letters, two check digits, then groups. The longest prefix that passes the mod-97 check is taken,
  // so a following capitalised word is not swallowed.
  text = text.replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, (candidate) => {
    const groups = candidate.split(' ');
    for (let keep = groups.length; keep > 0; keep -= 1) {
      if (ibanValid(groups.slice(0, keep).join(''))) return [mark('IBAN'), ...groups.slice(keep)].join(' ');
    }
    return candidate;
  });

  // Numbers introduced by what they are. These run before the card rule: a long account number can pass a card check.
  // After an account label the whole run of digits goes, however long and however it is separated.
  text = text.replace(
    new RegExp(String.raw`(\b(?:account|acct|a\/c)\b${LABEL})\d(?:[ ./-]?\d){5,}`, 'gi'),
    afterLabel('BANK_ACCOUNT'),
  );
  text = text.replace(
    new RegExp(String.raw`(\bsort\s*code${LABEL})\d{2}[ -]?\d{2}[ -]?\d{2}(?!\d)`, 'gi'),
    afterLabel('SORT_CODE'),
  );
  text = text.replace(
    new RegExp(String.raw`(\b(?:routing|aba)${LABEL})\d{9}(?!\d)`, 'gi'),
    afterLabel('ROUTING_NUMBER'),
  );
  text = text.replace(
    new RegExp(String.raw`(\b(?:ssn|social\s+security)${LABEL})\d{3}[ -]?\d{2}[ -]?\d{4}(?!\d)`, 'gi'),
    afterLabel('NATIONAL_ID'),
  );
  text = text.replace(
    new RegExp(String.raw`(\bpassport${LABEL})(?=[A-Z0-9]*\d)[A-Z0-9]{6,9}\b`, 'gi'),
    afterLabel('NATIONAL_ID'),
  );

  // Card: 13 to 19 digits in one run, or in the groupings cards are printed in, that pass the Luhn check.
  text = text.replace(
    /(?<!\d[.-]?)(?:\d{13,19}|\d{4}([ .-])\d{4}\1\d{4}\1\d{1,7}|\d{4}([ .-])\d{6}\2\d{4,5})(?![ .-]?\d)/g,
    (candidate) => (luhn(digitsOf(candidate)) ? mark('CARD') : candidate),
  );

  // Indian bank branch code.
  text = text.replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, () => mark('IFSC'));

  // National identity numbers recognisable by shape alone.
  text = text.replace(/(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, () => mark('NATIONAL_ID'));
  text = text.replace(/\b[A-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/g, () => mark('NATIONAL_ID'));
  text = text.replace(/\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/g, () => mark('NATIONAL_ID'));
  text = text.replace(/(?<!\d[ -]?)[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![ -]?\d)/g, (candidate) =>
    verhoeff(digitsOf(candidate)) ? mark('NATIONAL_ID') : candidate,
  );

  const redactions = [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
  return { text, redactions };
}
