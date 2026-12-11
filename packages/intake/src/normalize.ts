// Characters that take no space or look like a space but are not one: format characters, variation selectors,
// Hangul and Khmer fillers, the blank Braille cell.
const INVISIBLE = /\p{Cf}|\u034f|ᅟ|ᅠ|឴|឵|\u180e|⠀|ㅤ|ﾠ|[\ufe00-\ufe0f]/gu;
const DASHES = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
// Combining marks, and the Kirat Rai vowel signs: letters, but the only ones outside Hangul that compose with
// what stands before them, which is what makes a long run slow.
const MARK_RUN = /([\p{M}\u{16d63}\u{16d67}-\u{16d6a}]{8})[\p{M}\u{16d63}\u{16d67}-\u{16d6a}]+/gu;
const OTHER_DIGIT = /(?![0-9])\p{Nd}/gu;
const IS_DIGIT = /^\p{Nd}$/u;
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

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
  const folded = asciiDigits(
    input
      .replace(/\r\n?|[\u2028\u2029\u0085\f\v]/g, '\n')
      .replace(/\t/g, ' ')
      // Controls and invisible characters go first: one sitting between a letter and its accent would stop them
      // composing, and the result would change on a second pass.
      .replace(CONTROL, '')
      .replace(INVISIBLE, '')
      // No real text stacks more than a few marks on a letter, and a long run makes composing them very slow.
      // The halfwidth katakana sound marks are letters until NFKC turns them into combining marks.
      .replace(/\uff9e/g, '\u3099')
      .replace(/\uff9f/g, '\u309a')
      .replace(MARK_RUN, '$1')
      .normalize('NFKC')
      .replace(MARK_RUN, '$1')
      .replace(CONTROL, '')
      .replace(INVISIBLE, '')
      .replace(DASHES, '-'),
  );
  return folded
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}
