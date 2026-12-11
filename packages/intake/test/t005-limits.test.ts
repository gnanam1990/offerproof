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

test('no other letter composes with what stands before it', () => {
  // Outside Hangul, a code point that ends a canonical decomposition and is not a combining mark can be repeated
  // to make composing slow. If a Unicode upgrade adds one, this fails and MARK_RUN in normalize.ts needs it.
  const known = new Set([0x16d63, 0x16d67, 0x16d68, 0x16d69, 0x16d6a]);
  const found: string[] = [];
  for (let code = 0x80; code <= 0x10ffff; code += 1) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    if (code >= 0xac00 && code <= 0xd7a3) continue; // Hangul syllables: handled by arithmetic, bounded
    const parts = [...String.fromCodePoint(code).normalize('NFD')];
    if (parts.length < 2) continue;
    const last = parts.at(-1) as string;
    const lastCode = last.codePointAt(0) as number;
    if (!/^\p{M}$/u.test(last) && !known.has(lastCode)) found.push(lastCode.toString(16));
  }
  expect([...new Set(found)]).toEqual([]);
});
