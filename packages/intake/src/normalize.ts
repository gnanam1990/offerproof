// Characters that take no space or look like a space but are not one: format characters, variation selectors,
// Hangul and Khmer fillers, the blank Braille cell.
const INVISIBLE = /\p{Cf}|\u034f|ᅟ|ᅠ|឴|឵|\u180e|⠀|ㅤ|ﾠ|[\ufe00-\ufe0f]/gu;
const DASHES = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
const MARK_RUN = /(\p{M}{8})\p{M}+/gu;
const OTHER_DIGIT = /(?![0-9])\p{Nd}/gu;
const IS_DIGIT = /^\p{Nd}$/u;
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

const CHUNK = 1024;
/** Characters that attach to the one before them: marks, Hangul vowels and finals. A cut should not fall before one.
 * The compatibility and halfwidth vowels and final-only consonants are included because NFKC turns them into the attaching kind. */
const ATTACHES =
  /^[\p{M}\u1160-\u11ff\ud7b0-\ud7ff\u3133\u3135\u3136\u313a-\u313f\u314f-\u3163\u3187-\u318e\uffa3\uffa5\uffa6\uffaa-\uffaf\uffc2-\uffdc\u{16d63}\u{16d67}-\u{16d6a}]$/u;
/** True when a cut at `index` would separate a character from one that attaches to it, or split a pair. */
function attachesAt(text: string, index: number): boolean {
  const unit = text.charCodeAt(index);
  if (unit >= 0xdc00 && unit <= 0xdfff) return true; // the second half of a pair: step back to its first half
  return ATTACHES.test(String.fromCodePoint(text.codePointAt(index) as number));
}

/**
 * NFKC in bounded pieces. Composing a stretch of characters that all attach to what stands before them (combining
 * marks, Hangul jamo, some vowel signs) costs time that grows with the square of its length, and Unicode keeps
 * adding such characters. So the text is cut into pieces of at most CHUNK characters and each is composed alone:
 * the cost of a piece is bounded and the whole is linear. A cut is made just before an ASCII character when one
 * is near, which is always a safe place. In a long stretch with no ASCII at all the cut steps back, up to 64
 * characters, so that it does not fall before a mark or a Hangul vowel or final.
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
      else {
        // No ASCII near: step back to a place where the next character does not attach to the one before it.
        let back = end;
        while (back > end - 64 && attachesAt(text, back)) back -= 1;
        if (!attachesAt(text, back)) end = back;
        else if (text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end -= 1; // not inside a pair
      }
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
    // The halfwidth katakana sound marks are letters until NFKC turns them into combining marks; as marks they
    // fall under the cap below.
    .replace(/\uff9e/g, '\u3099')
    .replace(/\uff9f/g, '\u309a')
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
