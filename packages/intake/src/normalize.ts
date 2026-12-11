const INVISIBLE = /\p{Cf}|\u034f|\u180e|[\ufe00-\ufe0f]/gu;
const DASHES = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
const NON_ASCII_DIGIT = /\P{ASCII}/gu;
const IS_DIGIT = /^\p{Nd}$/u;

/** Any decimal digit of any script as 0-9. Unicode digit blocks are runs of ten, starting at zero. */
function asciiDigits(text: string): string {
  return text.replace(NON_ASCII_DIGIT, (char) => {
    if (!IS_DIGIT.test(char)) return char;
    const code = char.codePointAt(0) as number;
    let value = 0;
    while (value < 9 && IS_DIGIT.test(String.fromCodePoint(code - value - 1))) value += 1;
    return String(value);
  });
}

/**
 * One canonical text for every source format: composed Unicode, no invisible characters, plain hyphens, ASCII
 * digits, single spaces, and one line per non-empty line. Blank lines are dropped because a PDF does not carry
 * them, and the three formats must agree. Redaction runs on this text, so anything that could hide a number from
 * a pattern (a zero-width character, an en dash, a digit of another script) is removed or folded here.
 * Doing it twice changes nothing.
 */
export function normalizeText(input: string): string {
  const folded = asciiDigits(
    input
      // Invisible characters go first: one sitting between a letter and its accent would stop them composing.
      .replace(INVISIBLE, '')
      .normalize('NFKC')
      .replace(INVISIBLE, '')
      .replace(DASHES, '-'),
  );
  return (
    folded
      .replace(/\r\n?|[\u2028\u2029\u0085\f\v]/g, '\n')
      .replace(/\t/g, ' ')
      // eslint-disable-next-line no-control-regex -- removing control characters is the point
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
      .split('\n')
      .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
      .filter((line) => line.length > 0)
      .join('\n')
  );
}
