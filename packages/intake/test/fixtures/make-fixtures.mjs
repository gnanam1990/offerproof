// Writes the same offer letter as TXT, DOCX and PDF. Run: node packages/intake/test/fixtures/make-fixtures.mjs
// The three files are committed; this script is how they were made and how to change them together.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';

const here = import.meta.dirname;
const LINES = [
  'Offer of Employment',
  'Northwind Logistics Ltd, company number 09876543',
  '14 Harbour Road, Leeds LS1 4AB, United Kingdom',
  'From: hr@northwind-logistics.example',
  'Dear Priya Raman,',
  'We are pleased to offer you the role of Operations Analyst.',
  'Your start date is 12 January 2027 and your salary is GBP 38,000 per year.',
  'Before your start date, pay a refundable equipment deposit of GBP 250.',
  'Send the deposit to account number 31926819, sort code 60-16-13.',
  'You may also pay by card 4111 1111 1111 1111.',
  'Please send your National Insurance number QQ 12 34 56 C to confirm.',
  'Yours sincerely,',
  'Dana Whitfield, Talent Team',
];

writeFileSync(path.join(here, 'offer.txt'), LINES.join('\r\n') + '\r\n');

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const documentXml =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>` +
  LINES.map((line) => `<w:p><w:r><w:t xml:space="preserve">${xml(line)}</w:t></w:r></w:p>`).join('') +
  '<w:sectPr/></w:body></w:document>';
const docx = zipSync({
  '[Content_Types].xml': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  ),
  '_rels/.rels': strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  ),
  'word/document.xml': strToU8(documentXml),
});
writeFileSync(path.join(here, 'offer.docx'), docx);

const pdfText = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const stream = `BT\n/F1 11 Tf\n72 740 Td\n16 TL\n${LINES.map((line) => `(${pdfText(line)}) Tj\nT*`).join('\n')}\nET`;
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
];
let pdf = '%PDF-1.4\n';
const offsets = objects.map((body, index) => {
  const at = pdf.length;
  pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  return at;
});
const xref = pdf.length;
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(path.join(here, 'offer.pdf'), pdf, 'latin1');
