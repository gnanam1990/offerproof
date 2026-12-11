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
