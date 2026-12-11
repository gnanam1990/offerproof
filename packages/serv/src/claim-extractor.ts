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

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

export type ClaimExtraction =
  | {
      ok: true;
      claims: ExtractedClaim[];
      /** How many claims of the answer were not kept, by reason. */
      dropped: { unknownType: number; typeNotAllowed: number; spanNotInDocument: number; duplicate: number };
      requestId: string | null;
      cached: boolean;
    }
  | { ok: false; code: GraphRunFailureCode; requestId: string | null };

/**
 * Asks graph 1 for the checkable statements in a document, then keeps only what the code can stand behind:
 * a type from the fixed list that fits the kind of document, and a span that is in the document word for word
 * (line breaks and runs of spaces aside). The graph proposes claims; it cannot return a verdict.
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
  const dropped = { unknownType: 0, typeNotAllowed: 0, spanNotInDocument: 0, duplicate: 0 };
  const seen = new Set<string>();
  const claims: ExtractedClaim[] = [];
  for (const claim of run.output.claims) {
    const textSpan = squash(claim.text_span);
    if (!isClaimType(claim.type)) dropped.unknownType += 1;
    else if (!allowed.includes(claim.type)) dropped.typeNotAllowed += 1;
    else if (textSpan.length < 3 || !document.includes(textSpan)) dropped.spanNotInDocument += 1;
    else if (seen.has(`${claim.type}\n${textSpan}`)) dropped.duplicate += 1;
    else {
      seen.add(`${claim.type}\n${textSpan}`);
      claims.push({ type: claim.type, subject: { ...claim.subject }, textSpan });
    }
  }
  return { ok: true, claims, dropped, requestId: run.requestId, cached: run.cached };
}
