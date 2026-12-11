/**
 * One canonical text for every source format: composed Unicode, no invisible characters, single spaces, and one
 * line per non-empty line. Blank lines are dropped because a PDF does not carry them, and the three formats must
 * agree. Doing it twice changes nothing.
 */
export function normalizeText(input: string): string {
  return (
    input
      .normalize('NFKC')
      .replace(/\r\n?|[\u2028\u2029\u0085\f\v]/g, '\n')
      .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
      .replace(/\t/g, ' ')
      // eslint-disable-next-line no-control-regex -- removing control characters is the point
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
      .split('\n')
      .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
      .filter((line) => line.length > 0)
      .join('\n')
  );
}
