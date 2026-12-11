// T-005: a 20 MB file and a file with a wrong extension are refused with a clear error.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { IntakeError, MAX_FILE_BYTES, MAX_TEXT_CHARS, parseDocument, parseText } from '../src/index.js';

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
