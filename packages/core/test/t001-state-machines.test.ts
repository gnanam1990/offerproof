// T-001: every state x event pair of the case, lookup and claim machines has an expected result.
// The expected tables below are written out by hand, independent of the implementation's own tables.
import { describe, expect, test } from 'vitest';
import {
  CASE_EVENTS,
  CASE_STATES,
  CLAIM_EVENTS,
  CLAIM_STATES,
  LOOKUP_EVENTS,
  LOOKUP_STATES,
  nextCaseState,
  nextClaimState,
  nextLookupState,
  type Transition,
} from '../src/index.js';

type Row = readonly [from: string, event: string, to: string];

const CASE: Row[] = [
  ['DRAFT', 'CLAIMS_EXTRACTED', 'EXTRACTED'],
  ['DRAFT', 'FAIL', 'FAILED'],
  ['DRAFT', 'DELETE', 'DELETED'],
  ['EXTRACTED', 'PLAN_PROPOSED', 'PLANNED'],
  ['EXTRACTED', 'NOTHING_TO_CHECK', 'DONE'],
  ['EXTRACTED', 'FAIL', 'FAILED'],
  ['EXTRACTED', 'DELETE', 'DELETED'],
  ['PLANNED', 'PLAN_PRESENTED', 'AWAITING_APPROVAL'],
  ['PLANNED', 'FAIL', 'FAILED'],
  ['PLANNED', 'DELETE', 'DELETED'],
  ['AWAITING_APPROVAL', 'PLAN_APPROVED', 'RUNNING'],
  ['AWAITING_APPROVAL', 'FAIL', 'FAILED'],
  ['AWAITING_APPROVAL', 'DELETE', 'DELETED'],
  ['RUNNING', 'LOOKUPS_SETTLED', 'DONE'],
  ['RUNNING', 'FAIL', 'FAILED'],
  ['DONE', 'DELETE', 'DELETED'],
  ['FAILED', 'DELETE', 'DELETED'],
];

const LOOKUP: Row[] = [
  ['PLANNED', 'RESERVE', 'RESERVED'],
  ['PLANNED', 'SKIP', 'SKIPPED'],
  ['RESERVED', 'SEND', 'SENT'],
  ['RESERVED', 'ABANDON', 'SKIPPED'],
  ['SENT', 'RESULT_OK', 'OK'],
  ['SENT', 'RESULT_ERROR', 'SOURCE_ERROR'],
  ['SENT', 'RESULT_UNKNOWN', 'UNKNOWN'],
  ['UNKNOWN', 'RESULT_OK', 'OK'],
  ['UNKNOWN', 'RESULT_ERROR', 'SOURCE_ERROR'],
];

const CLAIM: Row[] = [
  ['EXTRACTED', 'CHECK_STARTED', 'CHECKING'],
  ['EXTRACTED', 'SKIP', 'NOT_CHECKED'],
  ['EXTRACTED', 'REMOVE', 'REMOVED'],
  ['CHECKING', 'VERDICT_SUPPORTED', 'SUPPORTED'],
  ['CHECKING', 'VERDICT_CONTRADICTED', 'CONTRADICTED'],
  ['CHECKING', 'VERDICT_UNVERIFIABLE', 'UNVERIFIABLE'],
  ['CHECKING', 'SKIP', 'NOT_CHECKED'],
];

function matrix(
  name: string,
  states: readonly string[],
  events: readonly string[],
  allowed: Row[],
  next: (state: never, event: never) => Transition<string>,
) {
  describe(name, () => {
    test('the expected table only names real states and events', () => {
      for (const [from, event, to] of allowed) {
        expect(states).toContain(from);
        expect(events).toContain(event);
        expect(states).toContain(to);
      }
    });
    for (const from of states) {
      for (const event of events) {
        const row = allowed.find(([f, e]) => f === from && e === event);
        test(`${from} + ${event} → ${row ? row[2] : 'refused'}`, () => {
          const result = next(from as never, event as never);
          if (row) expect(result).toEqual({ ok: true, state: row[2] });
          else expect(result).toEqual({ ok: false, from, event });
        });
      }
    }
  });
}

matrix('case', CASE_STATES, CASE_EVENTS, CASE, nextCaseState);
matrix('lookup', LOOKUP_STATES, LOOKUP_EVENTS, LOOKUP, nextLookupState);
matrix('claim', CLAIM_STATES, CLAIM_EVENTS, CLAIM, nextClaimState);

test('a running case cannot be deleted: money may still be in flight', () => {
  expect(nextCaseState('RUNNING', 'DELETE')).toEqual({ ok: false, from: 'RUNNING', event: 'DELETE' });
});

test('a lookup whose outcome is unknown never returns to a state that could be sent again', () => {
  for (const event of LOOKUP_EVENTS) {
    const result = nextLookupState('UNKNOWN', event);
    if (result.ok) expect(['OK', 'SOURCE_ERROR']).toContain(result.state);
  }
});

test('a state or event that is not in the table is refused, never read off a prototype', () => {
  expect(nextCaseState('DRAFT', 'toString' as never)).toEqual({ ok: false, from: 'DRAFT', event: 'toString' });
  expect(nextCaseState('constructor' as never, 'DELETE')).toEqual({ ok: false, from: 'constructor', event: 'DELETE' });
  expect(nextCaseState('NOPE' as never, 'DELETE')).toEqual({ ok: false, from: 'NOPE', event: 'DELETE' });
});
