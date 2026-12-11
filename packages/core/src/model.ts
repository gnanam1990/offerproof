import type { ClaimType, Verdict } from './claim-types.js';
import type { CaseState, ClaimState, LookupState } from './states.js';

export const CASE_KINDS = ['OFFER', 'CANDIDATE'] as const;
export type CaseKind = (typeof CASE_KINDS)[number];

/** One document being checked. Money is whole cents; the cap is set by the owner before any payment. */
export interface Case {
  id: string;
  kind: CaseKind;
  ownerId: string;
  state: CaseState;
  capCents: number;
  spentCents: number;
  createdAt: string;
  deletedAt: string | null;
}

/** One statement from the document, with the exact words it came from. */
export interface Claim {
  id: string;
  caseId: string;
  type: ClaimType;
  subject: Readonly<Record<string, string>>;
  textSpan: string;
  state: ClaimState;
  verdict: Verdict | null;
  verdictRule: string | null;
  verdictAt: string | null;
}

/** The subject's agreement to named kinds of lookup, for one case. Revoking it stops further lookups. */
export interface Consent {
  id: string;
  caseId: string;
  subject: string;
  scope: readonly ClaimType[];
  textVersion: string;
  acceptedAt: string;
  revokedAt: string | null;
}

/** One paid call to one source for one claim. */
export interface Lookup {
  id: string;
  claimId: string;
  serviceId: string;
  requestDigest: string;
  state: LookupState;
  priceCents: number | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** One step of a plan: which source to buy for which claim, or why none. */
export interface PlanStep {
  claimId: string;
  serviceKey: string | null;
  reason: string;
  estCents: number;
}

/** What was proposed by the planner graph and what policy approved. */
export interface Plan {
  id: string;
  caseId: string;
  graphRequestId: string | null;
  proposed: readonly PlanStep[];
  approved: readonly PlanStep[];
  estCents: number;
}

/** The fields kept from a lookup response, with a digest of the raw response. */
export interface Evidence {
  id: string;
  lookupId: string;
  sourceName: string;
  fetchedAt: string;
  fields: Readonly<Record<string, string | number | boolean | null>>;
  rawDigest: string;
}
