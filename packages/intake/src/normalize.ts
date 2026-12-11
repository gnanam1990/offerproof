// Characters that take no space or look like a space but are not one: format characters, variation selectors,
// Hangul and Khmer fillers, the blank Braille cell.
const INVISIBLE = /\p{Cf}|\u034f|ᅟ|ᅠ|឴|឵|\u180e|⠀|ㅤ|ﾠ|[\ufe00-\ufe0f]/gu;
const DASHES = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
const MARK_RUN = /(\p{M}{8})\p{M}+/gu;
const OTHER_DIGIT = /(?![0-9])\p{Nd}/gu;
const IS_DIGIT = /^\p{Nd}$/u;
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

const CHUNK = 4096;

/**
 * NFKC in bounded pieces. Composing a stretch of characters that all attach to what stands before them (combining
 * marks, Hangul jamo, some vowel signs) costs time that grows with the square of its length, and Unicode keeps
 * adding such characters. So the text is cut into pieces of at most CHUNK characters and each is composed alone:
 * the cost of a piece is bounded and the whole is linear. A cut is made just before an ASCII character when one
 * is near, which is always a safe place; only a stretch of thousands of non-ASCII characters is cut elsewhere, and
 * then a mark at the cut does not compose with the letter before it.
 */
function nfkc(text: string): string {
  if (text.length <= CHUNK) return text.normalize('NFKC');
  let out = '';
  let at = 0;
  while (at < text.length) {
    let end = Math.min(at + CHUNK, text.length);
    if (end < text.length) {
      let cut = end;
      while (cut > at + CHUNK / 2 && text.charCodeAt(cut) > 0x7f) cut -= 1;
      if (text.charCodeAt(cut) <= 0x7f) end = cut;
      else if (text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end -= 1; // not inside a pair
    }
    out += text.slice(at, end).normalize('NFKC');
    at = end;
  }
  return out;
}

/** Any decimal digit of any script as 0-9. Unicode digit blocks are runs of ten (sometimes several in a row), from zero. */
function asciiDigits(text: string): string {
  return text.replace(OTHER_DIGIT, (char) => {
    const code = char.codePointAt(0) as number;
    let offset = 0;
    while (offset < 40 && code - offset - 1 > 0x7f && IS_DIGIT.test(String.fromCodePoint(code - offset - 1)))
      offset += 1;
    return String(offset % 10);
  });
}

/**
 * One canonical text for every source format: composed Unicode, no invisible or control characters, plain hyphens,
 * ASCII digits, single spaces, and one line per non-empty line. Blank lines are dropped because a PDF does not
 * carry them. Redaction runs on this text, so anything that could hide a number from a pattern (a zero-width
 * character, an en dash, a digit of another script) is removed or folded here.
 */
export function normalizeText(input: string): string {
  const cleaned = input
    .replace(/\r\n?|[\u2028\u2029\u0085\f\v]/g, '\n')
    .replace(/\t/g, ' ')
    // Controls and invisible characters go first: one sitting between a letter and its accent would stop them
    // composing, and the result would change on a second pass.
    .replace(CONTROL, '')
    .replace(INVISIBLE, '')
    // No real text stacks more than a few marks on a letter.
    .replace(MARK_RUN, '$1');
  const folded = asciiDigits(
    nfkc(cleaned).replace(CONTROL, '').replace(INVISIBLE, '').replace(MARK_RUN, '$1').replace(DASHES, '-'),
  );
  return folded
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}
