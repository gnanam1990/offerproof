import { machine } from './machine.js';

// Case: one document being checked, from upload to report.
export const CASE_STATES = [
  'DRAFT',
  'EXTRACTED',
  'PLANNED',
  'AWAITING_APPROVAL',
  'RUNNING',
  'DONE',
  'FAILED',
  'DELETED',
] as const;
export type CaseState = (typeof CASE_STATES)[number];
export const CASE_EVENTS = [
  'CLAIMS_EXTRACTED',
  'PLAN_PROPOSED',
  'NOTHING_TO_CHECK',
  'PLAN_PRESENTED',
  'PLAN_APPROVED',
  'LOOKUPS_SETTLED',
  'FAIL',
  'DELETE',
] as const;
export type CaseEvent = (typeof CASE_EVENTS)[number];

/**
 * A running case has no DELETE: it must end first. A case that failed while running can still hold unsettled
 * lookups; the database refuses DELETED while any lookup is RESERVED, SENT or UNKNOWN.
 */
export const nextCaseState = machine<CaseState, CaseEvent>({
  DRAFT: { CLAIMS_EXTRACTED: 'EXTRACTED', FAIL: 'FAILED', DELETE: 'DELETED' },
  EXTRACTED: { PLAN_PROPOSED: 'PLANNED', NOTHING_TO_CHECK: 'DONE', FAIL: 'FAILED', DELETE: 'DELETED' },
  PLANNED: { PLAN_PRESENTED: 'AWAITING_APPROVAL', FAIL: 'FAILED', DELETE: 'DELETED' },
  AWAITING_APPROVAL: { PLAN_APPROVED: 'RUNNING', FAIL: 'FAILED', DELETE: 'DELETED' },
  RUNNING: { LOOKUPS_SETTLED: 'DONE', FAIL: 'FAILED' },
  DONE: { DELETE: 'DELETED' },
  FAILED: { DELETE: 'DELETED' },
  DELETED: {},
});

// Lookup: one paid call to one source for one claim.
export const LOOKUP_STATES = ['PLANNED', 'RESERVED', 'SENT', 'OK', 'SOURCE_ERROR', 'UNKNOWN', 'SKIPPED'] as const;
export type LookupState = (typeof LOOKUP_STATES)[number];
export const LOOKUP_EVENTS = [
  'RESERVE',
  'SKIP',
  'SEND',
  'ABANDON',
  'RESULT_OK',
  'RESULT_ERROR',
  'RESULT_UNKNOWN',
] as const;
export type LookupEvent = (typeof LOOKUP_EVENTS)[number];

/**
 * SENT is entered once and never re-entered: a lookup is sent at most one time. An UNKNOWN outcome can only be
 * resolved to OK or SOURCE_ERROR by reconciliation; it can never go back to a state that could be sent again.
 * SKIPPED covers both "never reserved" (cap reached) and "reserved, then abandoned before sending".
 */
export const nextLookupState = machine<LookupState, LookupEvent>({
  PLANNED: { RESERVE: 'RESERVED', SKIP: 'SKIPPED' },
  RESERVED: { SEND: 'SENT', ABANDON: 'SKIPPED' },
  SENT: { RESULT_OK: 'OK', RESULT_ERROR: 'SOURCE_ERROR', RESULT_UNKNOWN: 'UNKNOWN' },
  UNKNOWN: { RESULT_OK: 'OK', RESULT_ERROR: 'SOURCE_ERROR' },
  OK: {},
  SOURCE_ERROR: {},
  SKIPPED: {},
});

// Claim: one checkable statement. Its four verdict states are the verdict vocabulary.
export const CLAIM_STATES = [
  'EXTRACTED',
  'CHECKING',
  'SUPPORTED',
  'CONTRADICTED',
  'UNVERIFIABLE',
  'NOT_CHECKED',
  'REMOVED',
] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];
export const CLAIM_EVENTS = [
  'CHECK_STARTED',
  'VERDICT_SUPPORTED',
  'VERDICT_CONTRADICTED',
  'VERDICT_UNVERIFIABLE',
  'SKIP',
  'REMOVE',
] as const;
export type ClaimEvent = (typeof CLAIM_EVENTS)[number];

/** The owner may remove a claim only before checking starts. A verdict is final. */
export const nextClaimState = machine<ClaimState, ClaimEvent>({
  EXTRACTED: { CHECK_STARTED: 'CHECKING', SKIP: 'NOT_CHECKED', REMOVE: 'REMOVED' },
  CHECKING: {
    VERDICT_SUPPORTED: 'SUPPORTED',
    VERDICT_CONTRADICTED: 'CONTRADICTED',
    VERDICT_UNVERIFIABLE: 'UNVERIFIABLE',
    SKIP: 'NOT_CHECKED',
  },
  SUPPORTED: {},
  CONTRADICTED: {},
  UNVERIFIABLE: {},
  NOT_CHECKED: {},
  REMOVED: {},
});
