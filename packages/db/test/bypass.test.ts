// Each test here is an attempt to get around a rule with plain SQL, the way a bug or a careless script could.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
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
} from '@offerproof/core';
import { NOW, world, type World } from './helpers.js';

let w: World;
beforeEach(() => {
  w = world();
});
afterEach(() => w.db.close());

const consent = (id: string, scope: string) =>
  `INTO consents (id, case_id, subject, scope_json, text_version, accepted_at) VALUES ('${id}', 'case-1', 'candidate', '${scope}', 'v1', '${NOW}')`;
const personLookup = () => w.plan('lp', 'claim-repo');

describe('replace statements do not rewrite history', () => {
  test('a consent cannot be replaced to widen its scope', () => {
    w.db.exec(`INSERT ${consent('c1', '["EMPLOYER_EXISTED_IN_PERIOD"]')}`);
    expect(w.refused(`INSERT OR REPLACE ${consent('c1', '["CONTRIBUTED_TO_REPO"]')}`)).toMatch(/inserted once/);
    expect(personLookup).toThrow(/consent/);
  });

  test('a revoked consent cannot be replaced by a live one, or deleted and inserted again', () => {
    w.db.exec(`INSERT ${consent('c1', '["CONTRIBUTED_TO_REPO"]')}`);
    w.repo.consents.revoke('c1', NOW);
    expect(w.refused(`INSERT OR REPLACE ${consent('c1', '["CONTRIBUTED_TO_REPO"]')}`)).toMatch(/inserted once/);
    expect(w.refused("DELETE FROM consents WHERE id = 'c1'")).toMatch(/never deleted/);
    expect(personLookup).toThrow(/consent/);
  });

  test('a claim cannot be replaced, or have its id swapped, to become a person claim under a lookup', () => {
    w.plan('l1', 'claim-co');
    expect(
      w.refused(
        "INSERT OR REPLACE INTO claims (id, case_id, type, subject_json, text_span) VALUES ('claim-co', 'case-1', 'CONTRIBUTED_TO_REPO', '{}', 'x')",
      ),
    ).toMatch(/inserted once/);
    expect(w.refused("UPDATE claims SET type = 'CONTRIBUTED_TO_REPO' WHERE id = 'claim-co'")).toMatch(/cannot change/);
    expect(w.refused("UPDATE OR REPLACE claims SET id = 'claim-co' WHERE id = 'claim-repo'")).toMatch(/cannot change/);
    expect(w.db.prepare("SELECT type FROM claims WHERE id = 'claim-co'").get()).toEqual({ type: 'COMPANY_EXISTS' });
  });

  test('a lookup cannot be moved to another claim or replaced back to planned', () => {
    w.plan('l1', 'claim-co');
    w.run('case-1');
    w.reserve('l1');
    w.repo.lookups.setState('l1', 'RESERVED', 'SENT');
    expect(w.refused("UPDATE lookups SET claim_id = 'claim-repo' WHERE id = 'l1'")).toMatch(/cannot change/);
    expect(
      w.refused(
        `INSERT OR REPLACE INTO lookups (id, claim_id, service_id, request_digest, created_at) VALUES ('l1', 'claim-co', 's', 'd', '${NOW}')`,
      ),
    ).toMatch(/inserted once/);
    expect(w.repo.lookups.get('l1')?.state).toBe('SENT');
  });

  test('a case cannot be replaced to reset what it spent', () => {
    expect(
      w.refused(
        `INSERT OR REPLACE INTO cases (id, kind, owner_id, cap_cents, created_at) VALUES ('case-1', 'OFFER', 'o', 5000, '${NOW}')`,
      ),
    ).toMatch(/inserted once/);
  });
});

describe('rows are kept and keep their identity', () => {
  test('a claim with a verdict cannot be deleted and inserted again as new', () => {
    w.repo.claims.setState('claim-co', 'EXTRACTED', 'CHECKING');
    w.repo.claims.setState('claim-co', 'CHECKING', 'CONTRADICTED');
    expect(w.refused("DELETE FROM claims WHERE id = 'claim-co'")).toMatch(/never deleted/);
  });

  test('a lookup or a case row cannot be deleted', () => {
    w.plan('l1', 'claim-co');
    w.repo.lookups.setState('l1', 'PLANNED', 'SKIPPED');
    expect(w.refused("DELETE FROM lookups WHERE id = 'l1'")).toMatch(/never deleted/);
    w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
    w.repo.cases.setState('case-2', 'DRAFT', 'DELETED');
    expect(w.refused("DELETE FROM cases WHERE id = 'case-2'")).toMatch(/never deleted/);
  });

  test('a case with no rows under it still cannot change its id', () => {
    w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
    expect(w.refused("UPDATE cases SET id = 'case-3' WHERE id = 'case-2'")).toMatch(/cannot change its id/);
  });

  test('a claim cannot move to another case', () => {
    w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
    expect(w.refused("UPDATE claims SET case_id = 'case-2' WHERE id = 'claim-co'")).toMatch(/cannot change/);
  });

  test('a consent cannot move to another case or another subject', () => {
    w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
    w.db.exec(`INSERT ${consent('c1', '["CONTRIBUTED_TO_REPO"]')}`);
    expect(w.refused("UPDATE consents SET case_id = 'case-2' WHERE id = 'c1'")).toMatch(/only be revoked/);
    expect(w.refused("UPDATE consents SET subject = 'someone else' WHERE id = 'c1'")).toMatch(/only be revoked/);
  });

  test('a consent keeps its id, its text version and its time', () => {
    w.db.exec(`INSERT ${consent('c1', '["CONTRIBUTED_TO_REPO"]')}`);
    for (const change of ["id = 'c2'", "text_version = 'v2'", "accepted_at = '2030-01-01'"])
      expect(w.refused(`UPDATE consents SET ${change} WHERE id = 'c1'`), change).toMatch(/only be revoked/);
  });

  test('a lookup with nothing under it still cannot change its id', () => {
    w.plan('l1', 'claim-co');
    expect(w.refused("UPDATE lookups SET id = 'l9' WHERE id = 'l1'")).toMatch(/cannot change/);
  });

  test('a claim cannot be inserted already being checked', () => {
    expect(
      w.refused(
        "INSERT INTO claims (id, case_id, type, subject_json, text_span, state) VALUES ('c', 'case-1', 'COMPANY_EXISTS', '{}', 'x', 'CHECKING')",
      ),
    ).toMatch(/inserted once/);
  });

  test('a verdict cannot disagree with the state of its claim', () => {
    w.repo.claims.setState('claim-co', 'EXTRACTED', 'CHECKING');
    w.repo.claims.setState('claim-co', 'CHECKING', 'CONTRADICTED');
    expect(w.refused("UPDATE claims SET verdict = 'SUPPORTED' WHERE id = 'claim-co'")).toMatch(/CHECK/);
    w.db.exec("UPDATE claims SET verdict = 'CONTRADICTED' WHERE id = 'claim-co'");
  });
});

describe('the claim type table is closed', () => {
  test('a person type cannot be relabelled, added or removed', () => {
    expect(w.refused("UPDATE claim_types SET person_related = 0 WHERE type = 'CONTRIBUTED_TO_REPO'")).toMatch(
      /only by migration/,
    );
    expect(w.refused("INSERT INTO claim_types VALUES ('NEW_THING', 0)")).toMatch(/only by migration/);
    expect(w.refused("DELETE FROM claim_types WHERE type = 'SENDER_DOMAIN_AGE'")).toMatch(/only by migration/);
    expect(personLookup).toThrow(/consent/);
  });
});

describe('rows start at the start', () => {
  test('a lookup cannot be inserted already sent', () => {
    expect(
      w.refused(
        `INSERT INTO lookups (id, claim_id, service_id, request_digest, created_at, state) VALUES ('l1', 'claim-co', 's', 'd', '${NOW}', 'SENT')`,
      ),
    ).toMatch(/as planned/);
  });

  test('a consent cannot be inserted with a bad scope or already revoked', () => {
    for (const scope of ['[]', '["NOT_A_TYPE"]', '[5]', '[null]', '[["CONTRIBUTED_TO_REPO"]]'])
      expect(w.refused(`INSERT ${consent('c1', scope)}`)).toMatch(/scope/);
    expect(
      w.refused(
        `INSERT INTO consents (id, case_id, subject, scope_json, text_version, accepted_at, revoked_at) VALUES ('c1', 'case-1', 's', '["CONTRIBUTED_TO_REPO"]', 'v1', '${NOW}', '${NOW}')`,
      ),
    ).toMatch(/and live/);
  });

  test('a revocation with an empty time is refused', () => {
    w.db.exec(`INSERT ${consent('c1', '["CONTRIBUTED_TO_REPO"]')}`);
    expect(() => w.repo.consents.revoke('c1', '')).toThrow();
    expect(w.refused("UPDATE consents SET revoked_at = '' WHERE id = 'c1'")).toMatch(/CHECK/);
  });

  test('a claim cannot be inserted with a verdict, nor a case as done', () => {
    expect(
      w.refused(
        "INSERT INTO claims (id, case_id, type, subject_json, text_span, state, verdict) VALUES ('c', 'case-1', 'COMPANY_EXISTS', '{}', 'x', 'SUPPORTED', 'SUPPORTED')",
      ),
    ).toMatch(/inserted once/);
    expect(
      w.refused(
        `INSERT INTO cases (id, kind, owner_id, cap_cents, created_at, state) VALUES ('c9', 'OFFER', 'o', 5, '${NOW}', 'DONE')`,
      ),
    ).toMatch(/inserted once/);
  });

  test('no lookup for a removed claim or a deleted case', () => {
    w.repo.claims.setState('claim-co', 'EXTRACTED', 'REMOVED');
    expect(() => w.plan('l1', 'claim-co')).toThrow(/still being checked/);
    w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
    w.repo.claims.insert({ id: 'k2', caseId: 'case-2', type: 'COMPANY_EXISTS', subject: {}, textSpan: 'x' });
    w.repo.cases.setState('case-2', 'DRAFT', 'DELETED');
    expect(() => w.plan('l2', 'k2')).toThrow(/still being checked/);
  });
});

describe('state changes with plain SQL follow the state machines', () => {
  test('a lookup cannot skip the paying steps', () => {
    w.plan('l1', 'claim-co');
    for (const state of ['SENT', 'OK', 'UNKNOWN', 'SOURCE_ERROR'])
      expect(w.refused(`UPDATE lookups SET state = '${state}' WHERE id = 'l1'`)).toMatch(
        /state machine|reserved or sent only/,
      );
  });

  // The SQL cannot import the TypeScript tables, so this test reads both and fails when they drift apart.
  const machines = [
    ['cases', CASE_STATES, CASE_EVENTS, nextCaseState],
    ['claims', CLAIM_STATES, CLAIM_EVENTS, nextClaimState],
    ['lookups', LOOKUP_STATES, LOOKUP_EVENTS, nextLookupState],
  ] as const;
  for (const [table, states, events, next] of machines) {
    test(`${table}: the states and transitions in SQL are the ones in code`, () => {
      const sqlOf = (type: string, name: string) =>
        String(w.db.prepare('SELECT sql FROM sqlite_master WHERE type = ? AND name = ?').get(type, name)?.sql);
      const stateList = /state IN \(([^)]*)\)/.exec(sqlOf('table', table))?.[1] ?? '';
      expect([...stateList.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort()).toEqual([...states].sort());

      const inSql = [...sqlOf('trigger', `${table}_follow_the_state_machine`).matchAll(/'([A-Z_]+>[A-Z_]+)'/g)].map(
        (m) => m[1],
      );
      const inCode = new Set<string>();
      for (const from of states)
        for (const event of events) {
          const result = (next as (s: string, e: string) => Transition<string>)(from, event);
          if (result.ok) inCode.add(`${from}>${result.state}`);
        }
      expect(inSql.sort()).toEqual([...inCode].sort());
    });
  }
});
