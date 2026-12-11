// T-003: PDF, DOCX and TXT fixtures produce the same normalized text for the same content.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { normalizeText, parseDocument } from '../src/index.js';

const fixture = (name: string) => new Uint8Array(readFileSync(path.join(import.meta.dirname, 'fixtures', name)));

test('the three formats of the same letter give the same text', async () => {
  const txt = await parseDocument({ filename: 'offer.txt', bytes: fixture('offer.txt') });
  const docx = await parseDocument({ filename: 'offer.docx', bytes: fixture('offer.docx') });
  const pdf = await parseDocument({ filename: 'offer.pdf', bytes: fixture('offer.pdf') });
  expect([txt.format, docx.format, pdf.format]).toEqual(['TXT', 'DOCX', 'PDF']);
  expect(txt.text.split('\n')).toHaveLength(13);
  expect(txt.text).toContain('Northwind Logistics Ltd, company number 09876543');
  expect(docx.text).toBe(txt.text);
  expect(pdf.text).toBe(txt.text);
});

test('pasted text goes through the same normalization', () => {
  const pasted = '  Offer\u00a0of   Employment \r\n\r\n\r\n\tDear Priya,\u200b\r\nco\u00adoperate \ufb01rst';
  expect(normalizeText(pasted)).toBe('Offer of Employment\nDear Priya,\ncooperate first');
});

test('normalization is stable: doing it twice changes nothing', () => {
  const once = normalizeText('A\u0301  b\n\n\nc\u2028d\u0000e');
  expect(normalizeText(once)).toBe(once);
  expect(once).toBe('Á b\nc\nde');
});

test('a DOCX keeps tabs, line breaks and escaped characters as text', async () => {
  const { strToU8, zipSync } = await import('fflate');
  const body =
    '<w:document><w:body><w:p><w:r><w:t>Tom &amp; Co &lt;hr&gt;</w:t><w:tab/><w:t xml:space="preserve">x &#233;</w:t><w:br/><w:t>next</w:t></w:r></w:p><w:tbl><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tbl></w:body></w:document>';
  const bytes = zipSync({ 'word/document.xml': strToU8(body) });
  const parsed = await parseDocument({ filename: 'a.docx', bytes });
  expect(parsed.text).toBe('Tom & Co <hr> x é\nnext\ncell');
});

test('normalization folds what could hide a number: dashes, digits of other scripts, invisible marks', () => {
  expect(normalizeText('20\u201332\u201206 \u2212 ३१ ٤١ 4\u200e1\u20631')).toBe('20-32-06 - 31 41 411');
  const tricky = 'a\u200b\u0301';
  expect(normalizeText(tricky)).toBe('á');
  expect(normalizeText(normalizeText(tricky))).toBe(normalizeText(tricky));
});

test('a DOCX letterhead, footer and footnote are read, in reading order', async () => {
  const { strToU8, zipSync } = await import('fflate');
  const part = (text: string) => strToU8(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`);
  const bytes = zipSync({
    'word/footer1.xml': part('Registered in England No. 09876543'),
    'word/document.xml': part('Dear Priya,'),
    'word/header1.xml': part('Northwind Logistics Ltd'),
    'word/footnotes.xml': part('Subject to references.'),
    'word/styles.xml': part('not text'),
  });
  const parsed = await parseDocument({ filename: 'a.docx', bytes });
  expect(parsed.text).toBe(
    'Northwind Logistics Ltd\nDear Priya,\nSubject to references.\nRegistered in England No. 09876543',
  );
});

test('odd DOCX markup does not leak tags, repeat text or crash', async () => {
  const { strToU8, zipSync } = await import('fflate');
  const read = async (body: string) =>
    (await parseDocument({ filename: 'a.docx', bytes: zipSync({ 'word/document.xml': strToU8(body) }) })).text;
  expect(await read('<w:p><w:r><w:t xml:space="preserve"/></w:r></w:p><w:p><w:r><w:t>Account</w:t></w:r></w:p>')).toBe(
    'Account',
  );
  expect(await read('<w:p><w:r><w:t>a&#x110000;b&#99999999999;c&#xD800;d</w:t></w:r></w:p>')).toBe('abcd');
  expect(await read('<w:p><w:r><w:t>123</w:t><w:noBreakHyphen/><w:t>45</w:t></w:r></w:p>')).toBe('123-45');
  expect(
    await read(
      '<mc:AlternateContent><mc:Choice><w:p><w:r><w:t>box</w:t></w:r></w:p></mc:Choice><mc:Fallback><w:p><w:r><w:t>box</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent>',
    ),
  ).toBe('box');
});

test('the cells of a DOCX table row are one line', async () => {
  const { strToU8, zipSync } = await import('fflate');
  const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const row = (...cells: string[]) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;
  const body = `<w:tbl>${row('Sort code', '20-32-06')}${row('Account', '13579246')}</w:tbl><w:p><w:r><w:t\n>After</w:t></w:r></w:p>`;
  const parsed = await parseDocument({ filename: 'a.docx', bytes: zipSync({ 'word/document.xml': strToU8(body) }) });
  expect(parsed.text).toBe('Sort code 20-32-06\nAccount 13579246\nAfter');
});

test('every decimal digit of every script becomes its own value, and normalizing twice changes nothing', () => {
  for (let code = 0x80; code <= 0x1ffff; code += 1) {
    const char = String.fromCodePoint(code);
    if (!/^\p{Nd}$/u.test(char)) continue;
    let zero = code;
    while (/^\p{Nd}$/u.test(String.fromCodePoint(zero - 1))) zero -= 1;
    expect(normalizeText(`x${char}`), code.toString(16)).toBe(`x${(code - zero) % 10}`);
  }
  const odd = 'a\u0366\u001f\u0322bㅤc⠀d';
  expect(normalizeText(normalizeText(odd))).toBe(normalizeText(odd));
  expect(normalizeText('4111ㅤ1111⠀1111')).toBe('411111111111');
});

test('a DOCX tab written with a space before its slash is still a space', async () => {
  const { strToU8, zipSync } = await import('fflate');
  const body = '<w:p><w:r><w:t>account</w:t><w:tab /><w:t>number</w:t><w:tab /><w:t>31926819</w:t></w:r></w:p>';
  const parsed = await parseDocument({ filename: 'a.docx', bytes: zipSync({ 'word/document.xml': strToU8(body) }) });
  expect(parsed.text).toBe('account number 31926819');
});
