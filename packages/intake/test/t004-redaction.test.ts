// T-004: redaction removes bank account numbers, card numbers and national id patterns before text leaves the process.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseDocument, redact } from '../src/index.js';

/** [what, input, the secret that must be gone, the marker that replaces it] */
const REMOVED: [string, string, string, string][] = [
  ['card with spaces', 'pay by card 4111 1111 1111 1111 today', '4111 1111 1111 1111', '[REDACTED:CARD]'],
  ['card with dashes', 'card: 5500-0000-0000-0004.', '5500-0000-0000-0004', '[REDACTED:CARD]'],
  ['card without separators', 'Amex 378282246310005', '378282246310005', '[REDACTED:CARD]'],
  ['IBAN with spaces', 'IBAN GB82 WEST 1234 5698 7654 32', 'GB82 WEST 1234 5698 7654 32', '[REDACTED:IBAN]'],
  ['IBAN compact', 'send to DE89370400440532013000 now', 'DE89370400440532013000', '[REDACTED:IBAN]'],
  ['account number', 'account number 31926819, thanks', '31926819', '[REDACTED:BANK_ACCOUNT]'],
  ['account no. with colon', 'Account No.: 000123456789', '000123456789', '[REDACTED:BANK_ACCOUNT]'],
  ['a/c', 'A/C 50100123456789 HDFC', '50100123456789', '[REDACTED:BANK_ACCOUNT]'],
  ['acct #', 'acct # 12345678', '12345678', '[REDACTED:BANK_ACCOUNT]'],
  [
    'account number longer than any bank uses',
    'account number 123456789012345678901234',
    '123456789012345678901234',
    '[REDACTED:BANK_ACCOUNT]',
  ],
  [
    'account number with dots and slashes',
    'Account no: 1234.5678/9012-3456 78',
    '1234.5678/9012-3456 78',
    '[REDACTED:BANK_ACCOUNT]',
  ],
  ['card right after a full stop', 'Card No.4111111111111111', '4111111111111111', '[REDACTED:CARD]'],
  ['card right after a dash', 'card-4111 1111 1111 1111', '4111 1111 1111 1111', '[REDACTED:CARD]'],
  ['card with dots', 'card 4111.1111.1111.1111', '4111.1111.1111.1111', '[REDACTED:CARD]'],
  ['sort code', 'sort code 60-16-13', '60-16-13', '[REDACTED:SORT_CODE]'],
  ['routing number', 'Routing number: 021000021', '021000021', '[REDACTED:ROUTING_NUMBER]'],
  ['IFSC', 'IFSC HDFC0001234', 'HDFC0001234', '[REDACTED:IFSC]'],
  ['US social security number', 'SSN 123-45-6789', '123-45-6789', '[REDACTED:NATIONAL_ID]'],
  ['UK national insurance number', 'NI number QQ 12 34 56 C', 'QQ 12 34 56 C', '[REDACTED:NATIONAL_ID]'],
  ['UK national insurance number, compact', 'NINO AB123456C', 'AB123456C', '[REDACTED:NATIONAL_ID]'],
  ['Aadhaar', 'Aadhaar 2341 2341 2346', '2341 2341 2346', '[REDACTED:NATIONAL_ID]'],
  ['PAN', 'PAN ABCPE1234F', 'ABCPE1234F', '[REDACTED:NATIONAL_ID]'],
  ['passport number', 'Passport No: K1234567', 'K1234567', '[REDACTED:NATIONAL_ID]'],
];

/** Things a check needs, or that only look like secrets. They must stay. */
const KEPT = [
  'company number 09876543',
  'Company No. SC123456',
  'CIN U72900KA2015PTC082988',
  'call +44 20 7946 0958 or 020 7946 0958',
  'salary GBP 38,000 per year from 12 January 2027',
  'order 4111 1111 1111 1112',
  'reference 1234 5678 9012',
  'invoice 2026-12-11-000184',
  'LEI 5493001KJTIIGC8Y1R12',
  'postcode LS1 4AB and SW1A 1AA',
  'VAT GB 123 4567 89',
  'on account of the delay',
];

describe('secrets are removed', () => {
  for (const [what, input, secret, marker] of REMOVED) {
    test(what, () => {
      const result = redact(input);
      expect(result.text).not.toContain(secret);
      expect(result.text.replace(/\D/g, '')).not.toContain(secret.replace(/\D/g, '').slice(0, 99) || 'x');
      expect(result.text).toContain(marker);
      expect(result.redactions.reduce((sum, entry) => sum + entry.count, 0)).toBeGreaterThanOrEqual(1);
    });
  }
});

describe('everything else is kept', () => {
  for (const input of KEPT) {
    test(input, () => {
      expect(redact(input)).toEqual({ text: input, redactions: [] });
    });
  }
});

test('the result never carries the original values, only counts', () => {
  const result = redact('card 4111 1111 1111 1111 and card 5500 0000 0000 0004, SSN 123-45-6789');
  expect(result.redactions).toEqual([
    { kind: 'CARD', count: 2 },
    { kind: 'NATIONAL_ID', count: 1 },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/4111|5500|6789/);
});

test('redacting twice changes nothing more', () => {
  const once = redact('account number 31926819, sort code 60-16-13, card 4111 1111 1111 1111');
  expect(redact(once.text).text).toBe(once.text);
});

test('the fixture letter loses its account, sort code, card and insurance number and keeps the rest', async () => {
  const bytes = new Uint8Array(readFileSync(path.join(import.meta.dirname, 'fixtures', 'offer.pdf')));
  const { text } = await parseDocument({ filename: 'offer.pdf', bytes });
  const result = redact(text);
  for (const secret of ['31926819', '60-16-13', '4111', 'QQ 12 34 56 C']) expect(result.text).not.toContain(secret);
  expect(result.text).toContain('company number 09876543');
  expect(result.text).toContain('pay a refundable equipment deposit of GBP 250');
  expect(result.text).toContain(
    'Send the deposit to account number [REDACTED:BANK_ACCOUNT], sort code [REDACTED:SORT_CODE].',
  );
  expect(result.redactions.map((entry) => entry.kind).sort()).toEqual([
    'BANK_ACCOUNT',
    'CARD',
    'NATIONAL_ID',
    'SORT_CODE',
  ]);
});

// Found by review on real DOCX and PDF files: each of these reached storage before.
const REVIEW_REMOVED: [string, string[]][] = [
  ['Card: 5500 0000 0000 0004 12/27 123', ['5500 0000 0000 0004']],
  ['Card 4111111111111111 12/27 CVV 123', ['4111111111111111']],
  ['Cards: 4111 1111 1111 1111 5500 0000 0000 0004', ['4111 1111 1111 1111', '5500 0000 0000 0004']],
  ['card 4111 1111 1111\n1111 is on file', ['4111', '1111']],
  ['we hold as QQ 12\n34 56 C on record', ['QQ 12', '34 56 C']],
  ['IBAN GB29 NWBK 6016\n1331 9268 19', ['NWBK', '9268']],
  ['IBAN: GB29-NWBK-6016-1331-9268-19', ['NWBK', '9268']],
  ['iban: gb29 nwbk 6016 1331 9268 19', ['nwbk', '9268']],
  ['Acc No: 44556677', ['44556677']],
  ['Acc. No.: 44556677', ['44556677']],
  ['Acc: 44556677', ['44556677']],
  ['AC No: 50100123456788', ['50100123456788']],
  ['Bank account: 44556677', ['44556677']],
  ['Your account number is 31926819', ['31926819']],
  ['Account (GBP): 31926819', ['31926819']],
  ['Account no = 31926819', ['31926819']],
  ['Account number:\n31926819', ['31926819']],
  ['Sort Code: 20\u201332\u201306', ['20-32-06', '32']],
  ['Sort-code 20-32-06', ['20-32-06']],
  ['Sort code: 60.16.13', ['60.16.13']],
  ['sort code is 60-16-13', ['60-16-13']],
  ['passport number is 533380006', ['533380006']],
  ['Your SSN is 123456789', ['123456789']],
  ['SSN 123\u201345\u20136789', ['6789']],
  ['Routing transit number: 021000021', ['021000021']],
  ['ni no: ab 12 34 56 c', ['ab 12 34 56 c']],
  ['pan: abcpe1234f', ['abcpe1234f']],
  ['ifsc hdfc0001234', ['hdfc0001234']],
  ['Account number: ३१९२६८१९', ['31926819', '३१']],
  ['card 4111\u200e1111\u200e1111\u200e1111', ['4111']],
  ['card ４１１１ 1111 1111 1111', ['4111', '1111 1111']],
];

/** Data the checks need that an earlier version destroyed. */
const REVIEW_KEPT = [
  'Key account\n2019-2023',
  'Key account 2019-2023',
  'For questions about your account\n020 7946 0958',
  'Mobile: +919876510049',
  'Mobile: +91 98765 10049',
  'Registered in England No. 09876543',
  'github.com/priya-raman/route-planner, 2019-2023',
  'priya.raman@example.com',
];

describe('cases found by review on real files', () => {
  for (const [input, secrets] of REVIEW_REMOVED)
    test(`removed: ${JSON.stringify(input)}`, () => {
      const result = redact(input);
      for (const secret of secrets) expect(result.text).not.toContain(secret);
      expect(result.redactions.length).toBeGreaterThan(0);
    });
  for (const input of REVIEW_KEPT)
    test(`kept: ${JSON.stringify(input)}`, () => {
      expect(redact(input)).toEqual({ text: input, redactions: [] });
    });

  test('what follows a full account number on the line is kept', () => {
    expect(redact('Account no: 31926819 01/02/2026').text).toBe('Account no: [REDACTED:BANK_ACCOUNT] 01/02/2026');
    expect(redact('Account number 31926819 020 7946 0958').text).toBe(
      'Account number [REDACTED:BANK_ACCOUNT] 020 7946 0958',
    );
    expect(redact('card 4111 1111 1111 1111 2 times').text).toBe('card [REDACTED:CARD] 2 times');
  });

  test('redaction normalizes its input itself, so a caller cannot forget to', () => {
    expect(redact('card  4111\u00a01111\u200b 1111 1111').text).toBe('card [REDACTED:CARD]');
  });
});

// Second review round: a label and its value on two lines (a table cell, a PDF wrap), ":-", and what the
// card, account and identity rules wrongly took.
const ROUND_TWO_REMOVED: [string, string[]][] = [
  ['Sort code\n60-16-13', ['60-16-13']],
  ['Account\n13579246', ['13579246']],
  ['Bank account\n13579246', ['13579246']],
  ['Routing\n021000021', ['021000021']],
  ['SSN\n078051120', ['078051120']],
  ['Social Security\n078 05 1120', ['078 05 1120']],
  ['Passport\n533380006', ['533380006']],
  ['to sort code 20-32-06 and account\n13579246 at Barclays', ['20-32-06', '13579246']],
  ['Account Number:- 31926819', ['31926819']],
  ['Sort Code:- 60-16-13', ['60-16-13']],
  ['Passport No:- K1234567', ['K1234567']],
  ['Account no: 12 345678 90', ['345678', '12 3']],
  ['Aadhaar: 2341 2341 2346 9876543210', ['2341 2341 2346']],
  ['Aadhaar 2341 2341 2346 12/05/1990', ['2341 2341 2346']],
  ['NI number AB 123 456 C', ['AB 123 456 C']],
  ['2341 2341 2346 2341 2341 2346', ['2341']],
  ['ac no. 1234567', ['1234567']],
];

const ROUND_TWO_KEPT = [
  'Experience 2016 2017 2018 2019 2020 2021 2022 2023',
  '2015 2016 2017 2018',
  '2010\n2011\n2012\n2013',
  '1000 2000 3000 4000 5000',
  '2500 2500 3000 3000',
  'Tel: +44 2079 4609 5812',
  '2023 2024 2025',
  'Tel: +8613812345678',
  'Account 12/2019 - 05/2023',
  'A/C 2019-20',
  'Account 2019 2020',
  'AC 220-240 V',
  'ac 1234567',
  'to 12 34 56 a',
  'of 12 34 56 c',
  'ID 123456 A',
  'passport by 2026',
  'CIN U72200KA2019PTC123456',
];

describe('cases found by the second review round', () => {
  for (const [input, secrets] of ROUND_TWO_REMOVED)
    test(`removed: ${JSON.stringify(input)}`, () => {
      const result = redact(input);
      for (const secret of secrets) expect(result.text).not.toContain(secret);
    });
  for (const input of ROUND_TWO_KEPT)
    test(`kept: ${JSON.stringify(input)}`, () => {
      expect(redact(input)).toEqual({ text: input, redactions: [] });
    });

  test('the phone number or date after the number is kept', () => {
    expect(redact('Account no: 1234 5678 9012 01/02/2026').text).toBe('Account no: [REDACTED:BANK_ACCOUNT] 01/02/2026');
    expect(redact('For questions about your account\n020 7946 0958').redactions).toEqual([]);
  });
});

// Third review round: a line break anywhere inside the label phrase or the value, and the security findings.
const ROUND_THREE_REMOVED: [string, string[]][] = [
  ['your bank account\nnumber is 13579246', ['13579246']],
  ['your bank\naccount number is 13579246', ['13579246']],
  ['your passport\nnumber is 533380006', ['533380006']],
  ['your social\nsecurity number is 078 05 1120', ['078 05 1120']],
  ['your social security\nnumber is 078 05 1120', ['078 05 1120']],
  ['your sort\ncode is 20-32-06', ['20-32-06']],
  ['your sort code is 20-\n32-06', ['32-06']],
  ['social security number is 078\n05 1120', ['05 1120']],
  ['NI number\nis ab 12 34 56 c', ['ab 12 34 56 c']],
  ['Sort code\n(UK only) 20-32-06', ['20-32-06']],
  ['Account\nnumber 13579246', ['13579246']],
  ['Account: 20-32-06 13579246', ['20-32-06', '13579246']],
  ['A/C 60-16-13 31926819', ['60-16-13', '31926819']],
  ['Account number: 203206 13579246', ['203206', '13579246']],
  ['Account no: 2019 2020', ['2019 2020']],
  ['Account number ...... 31926819', ['31926819']],
  ['Account Number: - 31926819', ['31926819']],
  ['Aadhaar 2341 2341-2346', ['2341']],
  ['2341 2341\n2346', ['2341']],
  ['card 2200 0000 0000 0004', ['2200 0000']],
  ['ifsc hdfc0001234 and pan abcpe1234f', ['hdfc0001234', 'abcpe1234f']],
  ['hdfc0001234', ['hdfc0001234']],
  ['abcpe1234f', ['abcpe1234f']],
  ['ab 12 34 56 c', ['ab 12 34 56 c']],
  ['123-45-\n6789', ['6789']],
];

const ROUND_THREE_KEPT = [
  'Stipend 2500 3000 3500 4000 4500 5000',
  'Stipend 4500 4800 5100 5400 5700',
  'Bands 2050 2350 2700 3150',
  '2500\n3000\n3500\n4000',
  'Account 01/02/2026',
  'Account 2019 2020',
  'NI 43 1234',
  'Passport\nRequired by 1 June 2026',
  'manage the key account\n12 direct reports',
];

describe('cases found by the third review round', () => {
  for (const [input, secrets] of ROUND_THREE_REMOVED)
    test(`removed: ${JSON.stringify(input)}`, () => {
      const result = redact(input);
      for (const secret of secrets) expect(result.text).not.toContain(secret);
    });
  for (const input of ROUND_THREE_KEPT)
    test(`kept: ${JSON.stringify(input)}`, () => {
      expect(redact(input)).toEqual({ text: input, redactions: [] });
    });
});

// Fourth review round.
const ROUND_FOUR_REMOVED: [string, string[]][] = [
  ['Aadhaar Card No: 2341 2341 2346\n2. PAN Card No: ABCPE1234F', ['2341', 'ABCPE1234F']],
  ['Aadhaar card: 2341 2341 2346 9876543210', ['2341']],
  ['Adhaar ID 2341 2341 2346', ['2341']],
  ['2341 2341 2346\n12 MG Road', ['2341']],
  ['Bengaluru 560001 2341 2341 2346', ['2341']],
  ['2341 2341 2346 2024', ['2341']],
  ['2024 2341 2341 2346', ['2341']],
  ['2341 2341 2346 2341 2341 2346 2024', ['2341']],
  ['2341 2341 2346\n2500\n2019-2023\n2024\n2341 2341 2346', ['2341']],
  ['2341-2341-\n2346', ['2341']],
  ['4111-1111-\n1111-1111', ['4111', '1111']],
  ['card 4530 2750 3000 3270', ['4530']],
  ['Account number 1234-5678-\n9012', ['1234', '9012']],
  ['Account number: 12345678 901', ['12345678', '901']],
  ['Account number: 123456 7890', ['123456', '7890']],
  ['Account number 00-12-34 5678 9012', ['00-12-34', '5678', '9012']],
  ['Account 01-10-01 12345678', ['01-10-01', '12345678']],
  ['ac\n: 31926819', ['31926819']],
];

const ROUND_FOUR_KEPT = [
  'Tesco account: 2019-2021, Asda account: 2021-2023',
  'Key Account - 2019-2023 Nike',
  'Nike Account | 2019-2023',
  'Account: 2019-06-01',
  'Bands 2050 2350 2700 3150 3600',
  '+91 2341 2341 2346',
];

describe('cases found by the fourth review round', () => {
  for (const [input, secrets] of ROUND_FOUR_REMOVED)
    test(`removed: ${JSON.stringify(input)}`, () => {
      const result = redact(input);
      for (const secret of secrets) expect(result.text).not.toContain(secret);
    });
  for (const input of ROUND_FOUR_KEPT)
    test(`kept: ${JSON.stringify(input)}`, () => {
      expect(redact(input)).toEqual({ text: input, redactions: [] });
    });
  test('a phone number after a full account number is still kept', () => {
    expect(redact('Account number 31926819 020 7946 0958').text).toBe(
      'Account number [REDACTED:BANK_ACCOUNT] 020 7946 0958',
    );
  });
});

// Fifth review round.
describe('cases found by the fifth review round', () => {
  test('the line after an account number is left alone', () => {
    expect(redact('A/C No. 50100123456789\n18,00,000 per annum').text).toBe(
      'A/C No. [REDACTED:BANK_ACCOUNT]\n18,00,000 per annum',
    );
    expect(redact('Account No: 50100123456789\n4 January 2027 is your date of joining').text).toBe(
      'Account No: [REDACTED:BANK_ACCOUNT]\n4 January 2027 is your date of joining',
    );
    expect(redact('Account number: 13579246\n12 MG Road').text).toBe(
      'Account number: [REDACTED:BANK_ACCOUNT]\n12 MG Road',
    );
  });
  for (const input of [
    'Account: 2012 3456 7890',
    'A/C: 2001 2345 6789',
    'Bank account: 1990 1234 5678',
    'Account: 2012\n3456 7890',
    'Account: 07-01-16 1357 9246',
    'GB29-NWBK-6016-\n1331-9268-19',
  ])
    test(`removed: ${JSON.stringify(input)}`, () => {
      const result = redact(input);
      expect(result.text).not.toMatch(/\d{4}/);
      expect(result.redactions.length).toBeGreaterThan(0);
    });
  for (const input of ['Account 2019 2020 2021 2022', 'Account: 2019-06-01', 'Key account 2019-2023'])
    test(`kept: ${JSON.stringify(input)}`, () => {
      expect(redact(input)).toEqual({ text: input, redactions: [] });
    });
});

// Sixth review round: a grouped number that wraps onto a line of its own.
describe('cases found by the sixth review round', () => {
  for (const input of [
    'Account number: 12345678 9012\n3456',
    'Account no: 123456 7890 1234\n5678 9012',
    'Account number: 60-16-13\n3192 6819',
    'Account number\n10-11-12\n1234 5678',
    'Account number: 12345678 9012\n3456\nRegards',
  ])
    test(`removed: ${JSON.stringify(input)}`, () => {
      expect(redact(input).text).not.toMatch(/\d{4}/);
    });
});

// Seventh review round.
describe('cases found by the seventh review round', () => {
  test('a wrapped tail followed by other text is taken', () => {
    expect(redact('Account number: 12345678 9012\n3456.').text).toBe('Account number: [REDACTED:BANK_ACCOUNT].');
    expect(redact('Please credit account number 501001 2345 6789\n1234 with HDFC Bank').text).toBe(
      'Please credit account number [REDACTED:BANK_ACCOUNT] with HDFC Bank',
    );
  });
  test('a number wraps once, and lines of amounts under it are kept', () => {
    expect(redact('Account number: 13579246\n50000\n20000\n30000\n6000\nTotal').text).toBe(
      'Account number: [REDACTED:BANK_ACCOUNT]\n20000\n30000\n6000\nTotal',
    );
    expect(redact('Account No: 5010 0123 4567\n4 January 2027').text).toBe(
      'Account No: [REDACTED:BANK_ACCOUNT]\n4 January 2027',
    );
    expect(redact('Account number: 13579246\n12 MG Road').text).toBe(
      'Account number: [REDACTED:BANK_ACCOUNT]\n12 MG Road',
    );
  });
});

// Found by the automated reviewers on the pull request.
describe('cases found by automated review', () => {
  const removed: [string, string[]][] = [
    ['card 4000 0000 0000 0200', ['4000', '0200']],
    ['4530 2750 3000 3270 2026', ['4530', '3270']],
    ['2000 0000 0050', ['2000', '0050']],
    ['Account :\n- 12345678', ['12345678']],
    ['Account number: 123456\n7890 1234', ['123456', '7890', '1234']],
    ['Account number: 1234\n5678\n9012', ['1234', '5678', '9012']],
    ['Account number: 12\n34\n56\n78', ['12\n34', '56', '78']],
    ['Account no: 1234.5678/9012-3456 78', ['1234', '3456', '78']],
    ['Account: 1234 5678\n9012.', ['1234', '9012']],
  ];
  for (const [input, secrets] of removed)
    test(`removed: ${JSON.stringify(input)}`, () => {
      const result = redact(input);
      for (const secret of secrets) expect(result.text).not.toContain(secret);
    });
  test('an IBAN does not take the year after it', () => {
    expect(redact('IBAN ES91 2100 0418 4502 0005 1332 1975').text).toBe('IBAN [REDACTED:IBAN] 1975');
    expect(redact('IBAN ES91 2100 0418 4502 0005 1332 1976').text).toBe('IBAN [REDACTED:IBAN] 1976');
  });
  test('lines of amounts under an account number are still kept', () => {
    expect(redact('Account number: 13579246\n50000\n20000\n30000\nTotal').text).toBe(
      'Account number: [REDACTED:BANK_ACCOUNT]\n20000\n30000\nTotal',
    );
  });
});

// Follow-ups from the last two review rounds before M02 was merged.
describe('follow-ups after the merge review', () => {
  test('a word shaped like the start of an IBAN does not hide the IBAN after it', () => {
    expect(redact('Joining bonus for FY26\nIBAN GB29 NWBK 6016 1331 9268 19').text).toBe(
      'Joining bonus for FY26\nIBAN [REDACTED:IBAN]',
    );
    expect(redact('Grade IC04 IBAN DE89370400440532013000').text).toBe('Grade IC04 IBAN [REDACTED:IBAN]');
    expect(redact('IBAN ES91 2100 0418 4502 0005 1332\nIBAN GB29 NWBK 6016 1331 9268 19').text).toBe(
      'IBAN [REDACTED:IBAN]\nIBAN [REDACTED:IBAN]',
    );
  });
  test('a labelled card is taken when a security code or an expiry follows it', () => {
    expect(redact('card 4000 0000 0000 0200 123').text).not.toContain('0200');
    expect(redact('Card number: 4000 0000 0000 0200\n12/27\n123').text).not.toContain('4000');
  });
  test('an amount on the line under an account number is kept', () => {
    expect(redact('Account: 1234 5678\n125,000 per annum').text).toBe(
      'Account: [REDACTED:BANK_ACCOUNT]\n125,000 per annum',
    );
  });
  test('a number still short of six digits is taken whole even when a comma follows it', () => {
    expect(redact('Account number: 1234\n5678,9').text).not.toContain('1234');
    expect(redact('Account number: 12\n345678,90').text).not.toContain('345678');
  });
  test('a column of amounts under a grouped number loses one line at most', () => {
    expect(redact('Account: 123 456 789\n100\n200\n300\n400\nTotal').text).toBe(
      'Account: [REDACTED:BANK_ACCOUNT]\n200\n300\n400\nTotal',
    );
  });
  test('a year row under a numbered label with the dash on the next line is treated like the same-line form', () => {
    expect(redact('Account number :\n- 2019 2020 2021 2022').text).toBe(
      redact('Account number : - 2019 2020 2021 2022').text.replace(' : - ', ' :\n- '),
    );
  });
});

describe('follow-ups from the review of the follow-ups', () => {
  test.each([
    'Account number: 1234 5678\n9012 3456\n7890 1234',
    'A/C No: 5010 0123\n4567 8901\n2345',
    'Account number\n123 456 789\n012 345 678\n901 234 567',
  ])('a number wrapped over three full lines is taken whole: %j', (input) => {
    expect(redact(input).text).not.toMatch(/\d{3}/);
  });
  test('a comma after a wrapped group keeps it only when an amount follows', () => {
    expect(redact('Account number: 1234 5678\n9012,5').text).not.toContain('9012');
    expect(redact('Account number: 1234 5678\n9012,12 MG Road').text).not.toContain('9012');
    expect(redact('Account: 1234 5678\n1,25,000 per annum').text).toContain('1,25,000');
  });
  test('a labelled card with a year and a security code after it is taken', () => {
    expect(redact('card 4000 0000 0000 0200 2027 123').text).not.toContain('0200');
  });
});
