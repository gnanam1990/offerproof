import { unzipSync } from 'fflate';
import { IntakeError } from './errors.js';
import { normalizeText } from './normalize.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_CHARS = 100_000;
const MAX_PDF_PAGES = 100;
/** The most a DOCX body may unpack to. Guards against a small archive that expands to gigabytes. */
const MAX_DOCX_XML_BYTES = 20 * 1024 * 1024;
/** Raw text is cut off here, before normalization: whitespace can shrink, but not by more than this. */
const RAW_TEXT_LIMIT = MAX_TEXT_CHARS * 4;

export type DocumentFormat = 'TEXT' | 'TXT' | 'PDF' | 'DOCX';
export interface ParsedDocument {
  format: DocumentFormat;
  /** Normalized text. Not yet redacted. */
  text: string;
}

const startsWith = (bytes: Uint8Array, signature: string): boolean =>
  signature.split('').every((char, index) => bytes[index] === char.charCodeAt(0));
const looksLikePdf = (bytes: Uint8Array): boolean => startsWith(bytes, '%PDF-');
const looksLikeZip = (bytes: Uint8Array): boolean => startsWith(bytes, 'PK\u0003\u0004');

function finish(format: DocumentFormat, raw: string): ParsedDocument {
  const text = normalizeText(raw);
  if (text.length === 0)
    throw new IntakeError(
      'EMPTY',
      format === 'PDF'
        ? 'No text was found in this PDF. Scanned pages are images and cannot be read.'
        : 'The document has no text.',
    );
  if (text.length > MAX_TEXT_CHARS)
    throw new IntakeError('TEXT_TOO_LONG', `The document has more than ${MAX_TEXT_CHARS} characters of text.`);
  return { format, text };
}

/** Text pasted by the user. */
export function parseText(text: string): ParsedDocument {
  if (text.length > MAX_FILE_BYTES)
    throw new IntakeError('FILE_TOO_LARGE', `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  return finish('TEXT', text);
}

function readTxt(bytes: Uint8Array): string {
  if (looksLikePdf(bytes) || looksLikeZip(bytes) || bytes.includes(0))
    throw new IntakeError('TYPE_MISMATCH', 'This file is named .txt but is not plain text.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new IntakeError('TYPE_MISMATCH', 'This file is named .txt but is not plain text in UTF-8.');
  }
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return XML_ENTITIES[name] ?? whole;
  });
}

function readDocx(bytes: Uint8Array): string {
  if (!looksLikeZip(bytes))
    throw new IntakeError('TYPE_MISMATCH', 'This file is named .docx but is not a Word document.');
  let body: Uint8Array | undefined;
  try {
    body = unzipSync(bytes, {
      filter: (file) => {
        if (file.name !== 'word/document.xml') return false;
        if (file.originalSize > MAX_DOCX_XML_BYTES)
          throw new IntakeError('FILE_TOO_LARGE', 'The document is too large once unpacked.');
        return true;
      },
    })['word/document.xml'];
  } catch (error) {
    if (error instanceof IntakeError) throw error;
    throw new IntakeError('UNREADABLE', 'This Word document is damaged and cannot be read.');
  }
  if (body === undefined)
    throw new IntakeError('TYPE_MISMATCH', 'This file is named .docx but is not a Word document.');
  if (body.length > MAX_DOCX_XML_BYTES)
    throw new IntakeError('FILE_TOO_LARGE', 'The document is too large once unpacked.');
  return docxText(new TextDecoder('utf-8').decode(body));
}

/** Stops reading once a document has far more raw text than could survive normalization under the limit. */
function guardLength(text: string): void {
  if (text.length > RAW_TEXT_LIMIT)
    throw new IntakeError('TEXT_TOO_LONG', `The document has more than ${MAX_TEXT_CHARS} characters of text.`);
}

/**
 * Text runs, tabs, line breaks and paragraph ends of a Word body, in document order. One pass with indexOf:
 * the time is linear in the size of the XML whatever it contains.
 */
function docxText(xml: string): string {
  let text = '';
  let at = 0;
  for (;;) {
    const open = xml.indexOf('<', at);
    if (open === -1) break;
    const close = xml.indexOf('>', open);
    if (close === -1) break;
    const tag = xml.slice(open + 1, close);
    at = close + 1;
    if (tag === 'w:t' || tag.startsWith('w:t ')) {
      const end = xml.indexOf('</w:t>', at);
      if (end === -1) break;
      text += decodeXml(xml.slice(at, end));
      at = end + '</w:t>'.length;
      guardLength(text);
    } else if (tag === 'w:tab/') {
      // A tab typed in the text. `<w:tab w:val=… />` with attributes is a tab-stop setting, not text.
      text += '\t';
    } else if (tag === '/w:p' || /^w:(?:br|cr)[\s/]/.test(tag)) {
      text += '\n';
    }
  }
  return text;
}

async function readPdf(bytes: Uint8Array): Promise<string> {
  if (!looksLikePdf(bytes)) throw new IntakeError('TYPE_MISMATCH', 'This file is named .pdf but is not a PDF.');
  try {
    const { getDocumentProxy } = await import('unpdf');
    // pdf.js takes ownership of the buffer it is given, so it gets a copy.
    const pdf = await getDocumentProxy(Uint8Array.from(bytes), { verbosity: 0 });
    if (pdf.numPages > MAX_PDF_PAGES)
      throw new IntakeError('TEXT_TOO_LONG', `The PDF has more than ${MAX_PDF_PAGES} pages.`);
    let text = '';
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const content = await (await pdf.getPage(number)).getTextContent();
      for (const item of content.items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
      text += '\n';
      guardLength(text);
    }
    return text;
  } catch (error) {
    if (error instanceof IntakeError) throw error;
    throw new IntakeError('UNREADABLE', 'This PDF is damaged or protected and cannot be read.');
  }
}

/**
 * Turns an uploaded file into normalized text. The size is checked before anything is read, the type must be
 * one of three, and the content must be what the extension says.
 */
export async function parseDocument(input: { filename: string; bytes: Uint8Array }): Promise<ParsedDocument> {
  if (input.bytes.length > MAX_FILE_BYTES)
    throw new IntakeError('FILE_TOO_LARGE', `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const base = input.filename.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  const extension = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  if (extension === 'txt') return finish('TXT', readTxt(input.bytes));
  if (extension === 'docx') return finish('DOCX', readDocx(input.bytes));
  if (extension === 'pdf') return finish('PDF', await readPdf(input.bytes));
  throw new IntakeError('UNSUPPORTED_TYPE', 'Only TXT, PDF and DOCX files can be checked.');
}
