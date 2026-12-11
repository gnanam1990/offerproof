import { z } from 'zod';
import { CLAIM_TYPES, isClaimType, isPersonClaimType, type CaseKind, type ClaimType } from '@offerproof/core';
import type { GraphClient } from './client.js';
import { runGraph, type GraphRunFailureCode, type GraphRunStore } from './run.js';

/**
 * What graph 1 may return (the same rules as `graphs/claim-extractor/output.schema.json`). Nothing else passes:
 * an output with a verdict, a score or any other extra field is not a claim list. The type is a plain string
 * here, so that one unknown type drops one claim instead of the whole answer.
 */
export const ClaimExtractorOutput = z.strictObject({
  claims: z
    .array(
      z.strictObject({
        type: z.string().min(1).max(64),
        subject: z
          .record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/), z.string().max(200))
          .refine((subject) => Object.keys(subject).length <= 8),
        text_span: z.string().min(3).max(200),
      }),
    )
    .max(40),
});

export interface ExtractedClaim {
  type: ClaimType;
  subject: Record<string, string>;
  /** The words of the document, exactly as the document has them. */
  textSpan: string;
}

/** An offer is read for claims about the company and the sender; a resume for claims about the person. */
export const claimTypesFor = (kind: CaseKind): ClaimType[] =>
  CLAIM_TYPES.filter((type) => isPersonClaimType(type) === (kind === 'CANDIDATE'));

/** The words a subject may use. Anything else is not something a lookup is made about. */
export const SUBJECT_KEYS = [
  'company',
  'company_number',
  'address',
  'country',
  'domain',
  'email',
  'person',
  'handle',
  'amount',
  'payee',
  'employer',
  'role',
  'period',
  'repo',
  'account',
  'referee',
] as const;
/** The one value a graph may infer instead of copying: a two-letter country code that exists. */
const REGIONS = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const isCountryCode = (value: string): boolean => {
  try {
    return /^[A-Z]{2}$/.test(value) && value !== 'ZZ' && REGIONS.of(value) !== undefined;
  } catch {
    return false;
  }
};
/** Keys whose value is a number: compared without separators, against whole numbers of the text only. */
const COMPACT_KEYS = new Set(['company_number', 'account']);
const compact = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, '');

/** Composed the way intake composes the document, with runs of white space as one space. */
const squash = (text: string): string => text.normalize('NFKC').replace(/\s+/g, ' ').trim();
/** For comparing only: typographic quotes as plain ones. One character for one, so positions stay the same. */
const plainQuotes = (text: string): string =>
  text.replace(/[\u2018\u2019\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u2033]/g, '"');

/**
 * True when `value` stands in `text` as whole words: not as a piece of a longer word or number, and not as a
 * piece of a name joined by a hyphen, a dot or an underscore ("freight.example" in "northwind-freight.example").
 */
function standsIn(text: string, value: string): boolean {
  const inWord = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}]/u.test(char);
  const joins = (char: string | undefined): boolean => char === '-' || char === '.' || char === '_';
  for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
    const end = at + value.length;
    const before = inWord(text[at - 1]) || (joins(text[at - 1]) && inWord(text[at - 2]));
    const after = inWord(text[end]) || (joins(text[end]) && inWord(text[end + 1]));
    if (!(before && inWord(value[0])) && !(after && inWord(value[value.length - 1]))) return true;
  }
  return false;
}

/**
 * The numbers of a text, each written without its separators: a number is a run of words that hold a digit,
 * joined by single spaces, dots, slashes or hyphens ("0123 4567", "SC-123456"). Only whole runs are given, so a
 * piece of a number is not a number of the text.
 */
function numberRuns(text: string): string[] {
  const runs: string[] = [];
  let run = '';
  let joined = false; // the last thing seen was one joining character after a number word
  for (const [token] of text.matchAll(/[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu)) {
    const word = /^[\p{L}\p{N}]/u.test(token);
    if (word && /\p{N}/u.test(token) && (run === '' || joined)) {
      run += token;
      joined = false;
    } else if (!word && run !== '' && !joined && /^[ ./-]$/.test(token)) {
      joined = true;
    } else {
      if (run !== '') runs.push(run);
      run = word && /\p{N}/u.test(token) ? token : '';
      joined = false;
    }
  }
  if (run !== '') runs.push(run);
  return runs;
}

export type ClaimExtraction =
  | {
      ok: true;
      claims: ExtractedClaim[];
      /** How many claims of the answer were not kept, by reason. */
      dropped: {
        unknownType: number;
        typeNotAllowed: number;
        spanNotInDocument: number;
        /** A subject key outside the list, or a subject value that the document does not contain. */
        subjectNotInDocument: number;
        duplicate: number;
      };
      requestId: string | null;
      cached: boolean;
      stored: boolean;
    }
  | { ok: false; code: GraphRunFailureCode; requestId: string | null };

/**
 * Asks graph 1 for the checkable statements in a document, then keeps only what the code can stand behind:
 * a type from the fixed list that fits the kind of document, and a span that is in the document word for word
 * (line breaks and runs of spaces aside), and a subject made of words the document itself contains. A document
 * cannot make the graph point a claim at a company it never names. The graph proposes claims; it cannot return a
 * verdict.
 */
export async function extractClaims(options: {
  client: GraphClient;
  store: GraphRunStore;
  graphId: string;
  /** The redacted, normalized text of the document. */
  text: string;
  kind: CaseKind;
  caseId: string | null;
  newId: () => string;
  now: () => string;
}): Promise<ClaimExtraction> {
  const allowed = claimTypesFor(options.kind);
  const run = await runGraph({
    client: options.client,
    store: options.store,
    graphId: options.graphId,
    input: { kind: options.kind, claim_types: allowed, text: options.text },
    parse: (value) => {
      const parsed = ClaimExtractorOutput.safeParse(value);
      return parsed.success ? parsed.data : null;
    },
    caseId: options.caseId,
    newId: options.newId,
    now: options.now,
  });
  if (!run.ok) return run;

  const document = squash(options.text);
  const comparable = plainQuotes(document);
  const lower = comparable.toLowerCase();
  const dropped = { unknownType: 0, typeNotAllowed: 0, spanNotInDocument: 0, subjectNotInDocument: 0, duplicate: 0 };
  const seen = new Set<string>();
  const claims: ExtractedClaim[] = [];
  for (const claim of run.output.claims) {
    const span = plainQuotes(squash(claim.text_span));
    const at = span.length < 3 ? -1 : comparable.indexOf(span);
    // An empty value says nothing and is left out; it does not cost the claim.
    const subject = Object.fromEntries(
      Object.entries(claim.subject)
        .map(([key, value]): [string, string] => [key, squash(value)])
        .filter(([, value]) => value.length > 0)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
    const found = (text: string, key: string, value: string): boolean => {
      const wanted = plainQuotes(value).toLowerCase();
      if (COMPACT_KEYS.has(key)) return compact(wanted).length >= 3 && numberRuns(text).includes(compact(wanted));
      return wanted.length >= 3 && standsIn(text, wanted);
    };
    const located = Object.entries(subject).filter(([key, value]) => !(key === 'country' && isCountryCode(value)));
    const spanLower = span.toLowerCase();
    const subjectHolds =
      Object.keys(subject).every((key) => (SUBJECT_KEYS as readonly string[]).includes(key)) &&
      located.every(([key, value]) => found(lower, key, value)) &&
      // The subject is about what the span says: at least one of its values is in the span itself.
      (located.length === 0 || located.some(([key, value]) => found(spanLower, key, value)));
    const identity = `${claim.type}\n${span}\n${JSON.stringify(subject)}`;
    if (!isClaimType(claim.type)) dropped.unknownType += 1;
    else if (!allowed.includes(claim.type)) dropped.typeNotAllowed += 1;
    else if (at === -1) dropped.spanNotInDocument += 1;
    else if (!subjectHolds) dropped.subjectNotInDocument += 1;
    else if (seen.has(identity)) dropped.duplicate += 1;
    else {
      seen.add(identity);
      // The span is kept as the document has it, not as the graph typed it.
      claims.push({ type: claim.type, subject, textSpan: document.slice(at, at + span.length) });
    }
  }
  return { ok: true, claims, dropped, requestId: run.requestId, cached: run.cached, stored: run.stored };
}
