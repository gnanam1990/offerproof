// T-005: a 20 MB file and a file with a wrong extension are refused with a clear error.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { IntakeError, MAX_FILE_BYTES, MAX_TEXT_CHARS, normalizeText, parseDocument, parseText } from '../src/index.js';

const fixture = (name: string) => new Uint8Array(readFileSync(path.join(import.meta.dirname, 'fixtures', name)));

async function refusal(input: { filename: string; bytes: Uint8Array }): Promise<IntakeError> {
  try {
    await parseDocument(input);
  } catch (error) {
    if (error instanceof IntakeError) return error;
    throw error;
  }
  throw new Error('Expected the document to be refused');
}

test('a 20 MB file is refused before it is read', async () => {
  const error = await refusal({ filename: 'big.pdf', bytes: new Uint8Array(20 * 1024 * 1024) });
  expect(error.code).toBe('FILE_TOO_LARGE');
  expect(error.message).toBe(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
});

test('a file type that is not TXT, PDF or DOCX is refused', async () => {
  for (const filename of ['offer.exe', 'offer.doc', 'offer.html', 'offer', 'offer.pdf.js', '.pdf']) {
    const error = await refusal({ filename, bytes: fixture('offer.txt') });
    expect(error.code, filename).toBe('UNSUPPORTED_TYPE');
    expect(error.message).toBe('Only TXT, PDF and DOCX files can be checked.');
  }
});

test('a file whose content is not what its extension says is refused', async () => {
  expect((await refusal({ filename: 'offer.pdf', bytes: fixture('offer.txt') })).code).toBe('TYPE_MISMATCH');
  expect((await refusal({ filename: 'offer.docx', bytes: fixture('offer.pdf') })).code).toBe('TYPE_MISMATCH');
  expect((await refusal({ filename: 'offer.txt', bytes: fixture('offer.pdf') })).code).toBe('TYPE_MISMATCH');
  expect((await refusal({ filename: 'offer.txt', bytes: fixture('offer.docx') })).code).toBe('TYPE_MISMATCH');
  expect((await refusal({ filename: 'offer.txt', bytes: new Uint8Array([0xff, 0xfe, 0x00, 0x41]) })).code).toBe(
    'TYPE_MISMATCH',
  );
  const zipWithoutWord = zipSync({ 'evil.txt': strToU8('hello') });
  expect((await refusal({ filename: 'offer.docx', bytes: zipWithoutWord })).code).toBe('TYPE_MISMATCH');
});

test('a broken PDF or DOCX is refused, not crashed on', async () => {
  const brokenPdf = new TextEncoder().encode('%PDF-1.4\nthis is not really a pdf');
  expect((await refusal({ filename: 'offer.pdf', bytes: brokenPdf })).code).toBe('UNREADABLE');
  const brokenDocx = fixture('offer.docx').slice(0, 200);
  expect(['UNREADABLE', 'TYPE_MISMATCH']).toContain(
    (await refusal({ filename: 'offer.docx', bytes: brokenDocx })).code,
  );
});

test('a small DOCX that unpacks to something huge is refused', async () => {
  const bomb = zipSync({ 'word/document.xml': new Uint8Array(30 * 1024 * 1024) }, { level: 9 });
  expect(bomb.length).toBeLessThan(MAX_FILE_BYTES);
  expect((await refusal({ filename: 'offer.docx', bytes: bomb })).code).toBe('FILE_TOO_LARGE');
});

test('an empty document and one with too much text are refused', async () => {
  expect((await refusal({ filename: 'offer.txt', bytes: new TextEncoder().encode(' \n\t\n') })).code).toBe('EMPTY');
  expect(() => parseText('')).toThrow(IntakeError);
  const long = new TextEncoder().encode('word '.repeat(MAX_TEXT_CHARS));
  expect((await refusal({ filename: 'offer.txt', bytes: long })).code).toBe('TEXT_TOO_LONG');
});

test('a file name with a path in it is judged by its last part only', async () => {
  const parsed = await parseDocument({ filename: '../../etc/offer.TXT', bytes: fixture('offer.txt') });
  expect(parsed.format).toBe('TXT');
});

test('a hostile DOCX body is read in linear time and cut off early', async () => {
  // Many unclosed text runs made the earlier pattern-based reader quadratic.
  const unclosed = zipSync({ 'word/document.xml': strToU8('<w:t>'.repeat(400_000)) });
  const started = performance.now();
  expect((await refusal({ filename: 'a.docx', bytes: unclosed })).code).toBe('EMPTY');
  expect(performance.now() - started).toBeLessThan(2000);

  const endless = zipSync({
    'word/document.xml': strToU8('<w:p><w:r><w:t>' + 'a b '.repeat(2_000_000) + '</w:t></w:r></w:p>'),
  });
  expect((await refusal({ filename: 'a.docx', bytes: endless })).code).toBe('TEXT_TOO_LONG');
});

test('a tab-stop setting in a DOCX is not text', async () => {
  const body =
    '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br w:type="page"/><w:t>c</w:t></w:r></w:p>';
  const parsed = await parseDocument({ filename: 'a.docx', bytes: zipSync({ 'word/document.xml': strToU8(body) }) });
  expect(parsed.text).toBe('a b\nc');
});

test('a text file of characters that expand when normalized is refused quickly', async () => {
  const bytes = new TextEncoder().encode('ﷺ'.repeat(3_300_000));
  const started = performance.now();
  expect((await refusal({ filename: 'a.txt', bytes })).code).toBe('TEXT_TOO_LONG');
  expect(performance.now() - started).toBeLessThan(2000);
});

test('a long run of combining marks does not stall normalization', async () => {
  const marks = 'a' + '\u0301'.repeat(49_000) + '\u0316'.repeat(49_000);
  const started = performance.now();
  expect((await parseDocument({ filename: 'a.txt', bytes: new TextEncoder().encode(marks) })).text.length).toBeLessThan(
    20,
  );
  expect(performance.now() - started).toBeLessThan(1000);
});

test('a DOCX table with hundreds of thousands of empty cells is refused quickly', async () => {
  const body = `<w:tbl><w:tr>${'<w:tc><w:p></w:p></w:tc>'.repeat(800_000)}</w:tr></w:tbl>`;
  const started = performance.now();
  const error = await refusal({ filename: 'a.docx', bytes: zipSync({ 'word/document.xml': strToU8(body) }) });
  expect(error.code).toBe('TEXT_TOO_LONG');
  expect(performance.now() - started).toBeLessThan(2000);
});

test('letters that turn into combining marks do not stall normalization either', async () => {
  const text = 'a' + '\u0301\uff9e'.repeat(190_000);
  const started = performance.now();
  await parseDocument({ filename: 'a.txt', bytes: new TextEncoder().encode(text) }).catch(() => undefined);
  expect(performance.now() - started).toBeLessThan(1000);
  expect(normalizeText('\uff76\uff9e\uff78\uff9e \uff8a\uff9f')).toBe('\u30ac\u30b0 \u30d1');
});

test('letters that compose with the letter before them do not stall normalization', () => {
  const started = performance.now();
  normalizeText('a' + '\u{16D68}'.repeat(199_999));
  normalizeText('a' + ('\u{16D68}'.repeat(8) + '\u0301').repeat(40_000));
  expect(performance.now() - started).toBeLessThan(1000);
});

test('the shapes that stalled normalization in review no longer do', () => {
  const sound = '\uff9e';
  const run = (markChar: string, count: number) => (markChar.repeat(8) + sound).repeat(count);
  const three = run('\u0344', 150) + run('\u0f75', 150) + run('\u0f73', 155);
  const shapes = [
    (three + sound.repeat(4096 - three.length)).repeat(97),
    (run('\u0344', 227) + run('\u0f73', 228)).repeat(96),
    '\u0f73\uff9e'.repeat(199_000),
    'a' + ('\u{16D68}'.repeat(8) + '\u1161').repeat(23_528),
    'a' + '\u{16D68}\u1161'.repeat(133_000),
    '\u1100' + '\u1161\u11a8'.repeat(199_000),
    ('\u{16D68}'.repeat(8) + '\u3151').repeat(40_000),
    '\u0301\u0316\uff9e\u{16D67}\u1161'.repeat(60_000),
    '\u4e2d\u6587'.repeat(199_000),
  ];
  for (const shape of shapes) {
    const started = performance.now();
    normalizeText(shape);
    expect(performance.now() - started, shape.slice(0, 12)).toBeLessThan(700);
  }
});

test('long real text normalizes the same in pieces as it would whole', () => {
  const samples = [
    'Ti\u00ea\u0301ng Vi\u00ea\u0323t cu\u0309a t\u00f4i, ',
    '\ud55c\uad6d\uc5b4 \u1112\u1161\u11ab\u1100\u1173\u11af, ',
    '\u0939\u093f\u0928\u094d\u0926\u0940 \u0ba4\u0bae\u0bbf\u0bb4\u0bcd, ',
    '\uff76\uff9e\uff78\uff9e \u30cf\u309a, ',
    'e\u0301 n\u0303 \ufb01 \u2460, ',
  ];
  for (const sample of samples) {
    const long = sample.repeat(2000);
    expect(normalizeText(long)).toBe(long.normalize('NFKC').replace(/\s+/g, ' ').trim());
  }
  // No spaces or ASCII at all, decomposed, so cuts cannot use an ASCII character: marks and Hangul vowels still
  // compose with the letter before them, and an astral character is never split.
  for (const dense of [
    'Tie\u0302\u0301ngVie\u0323\u0302t',
    '\u1112\u1161\u11ab\u1100\u1173\u11af',
    '\u{1d7d8}\u{1f600}\u4e2d',
  ]) {
    const long = dense.repeat(3000);
    expect(normalizeText(long)).toBe(long.normalize('NFKC'));
    expect(normalizeText(normalizeText(long))).toBe(normalizeText(long));
  }
});

test('the katakana sound marks are folded to their combining form', () => {
  expect(normalizeText('a' + '\u0301\uff9e'.repeat(50))).toBe(normalizeText('a' + '\u0301\u3099'.repeat(50)));
});

test('a long run of compatibility jamo with no ASCII gives the same text as the whole-string form', () => {
  const long = '\u314e\u314f\u3134\u3131\u3161\u3139'.repeat(400);
  expect(normalizeText(long)).toBe(long.normalize('NFKC'));
  expect(normalizeText(normalizeText(long))).toBe(normalizeText(long));
});

test('final-only compatibility consonants and Kirat Rai vowel signs stay with the letter before them', () => {
  for (const long of [
    '네ㄳㅋ'.repeat(400),
    '\u{16d43}\u{16d67}\u{16d67}'.repeat(700),
    '中'.repeat(1023) + '가ㄳ' + '中'.repeat(1100),
  ]) {
    expect(normalizeText(long)).toBe(long.normalize('NFKC'));
    expect(normalizeText(normalizeText(long))).toBe(normalizeText(long));
  }
});

test('a cut never falls before a character that attaches, whatever its form', () => {
  for (const tail of ['ㄱㅏ', '\u0301\u{1d165}', '\u{1d400}\u0301', 'ﾡￂ']) {
    const long = '中'.repeat(1023) + tail + '中'.repeat(1100);
    expect(normalizeText(long), tail).toBe(long.normalize('NFKC'));
    expect(normalizeText(normalizeText(long)), tail).toBe(normalizeText(long));
  }
});

test('a DOCX body of unclosed fallback tags is read in linear time', async () => {
  const bytes = zipSync({
    'word/document.xml': strToU8('<mc:Fallback>'.repeat(200_000) + '<w:p><w:r><w:t>x</w:t></w:r></w:p>'),
  });
  const started = performance.now();
  expect((await parseDocument({ filename: 'a.docx', bytes })).text).toBe('x');
  expect(performance.now() - started).toBeLessThan(1000);
});
