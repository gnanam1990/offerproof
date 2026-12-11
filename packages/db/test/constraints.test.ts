// The database refuses rows that would break consent, the spend cap or the one-reserve-per-lookup rule,
// whatever the calling code does.
import { beforeEach, afterEach, describe, expect, test } from 'vitest';
import { createRepositories, migrate, openDatabase, type Database, type Repositories } from '../src/index.js';

const NOW = '2026-12-11T10:00:00.000Z';
let db: Database;
let repo: Repositories;
beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db);
  repo = createRepositories(db);
  repo.cases.insert({ id: 'case-1', kind: 'CANDIDATE', ownerId: 'owner-1', capCents: 50, createdAt: NOW });
  repo.claims.insert({
    id: 'claim-repo',
    caseId: 'case-1',
    type: 'CONTRIBUTED_TO_REPO',
    subject: { repo: 'a/b' },
    textSpan: 'Contributed to a/b',
  });
  repo.claims.insert({
    id: 'claim-co',
    caseId: 'case-1',
    type: 'COMPANY_EXISTS',
    subject: { name: 'Acme Ltd' },
    textSpan: 'Acme Ltd',
  });
});
afterEach(() => db.close());

const running = () => {
  repo.cases.setState('case-1', 'DRAFT', 'EXTRACTED');
  repo.cases.setState('case-1', 'EXTRACTED', 'PLANNED');
  repo.cases.setState('case-1', 'PLANNED', 'AWAITING_APPROVAL');
  repo.cases.setState('case-1', 'AWAITING_APPROVAL', 'RUNNING');
};
const reserve = (lookupId: string) => {
  db.prepare(
    "INSERT INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES (?, 'case-1', ?, 'RESERVE', 5, ?, ?)",
  ).run(`r-${lookupId}`, lookupId, `k-${lookupId}`, NOW);
  repo.lookups.setState(lookupId, 'PLANNED', 'RESERVED');
};
const lookup = (id: string, claimId: string) => ({
  id,
  claimId,
  serviceId: 'svc',
  requestDigest: `digest-${id}`,
  createdAt: NOW,
});

describe('consent', () => {
  test('a lookup about a person is refused when there is no consent', () => {
    expect(() => repo.lookups.insert(lookup('l1', 'claim-repo'))).toThrow(/consent/);
  });

  test('a lookup about a person is refused when the consent does not cover that claim type', () => {
    repo.consents.insert({
      id: 'c1',
      caseId: 'case-1',
      subject: 'candidate',
      scope: ['EMPLOYER_EXISTED_IN_PERIOD'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    expect(() => repo.lookups.insert(lookup('l1', 'claim-repo'))).toThrow(/consent/);
  });

  test('a lookup about a person is accepted when a live consent covers that claim type', () => {
    repo.consents.insert({
      id: 'c1',
      caseId: 'case-1',
      subject: 'candidate',
      scope: ['CONTRIBUTED_TO_REPO'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    repo.lookups.insert(lookup('l1', 'claim-repo'));
    expect(repo.lookups.get('l1')?.state).toBe('PLANNED');
  });

  test('a revoked consent no longer allows a lookup', () => {
    repo.consents.insert({
      id: 'c1',
      caseId: 'case-1',
      subject: 'candidate',
      scope: ['CONTRIBUTED_TO_REPO'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    expect(repo.consents.revoke('c1', NOW)).toBe(true);
    expect(() => repo.lookups.insert(lookup('l1', 'claim-repo'))).toThrow(/consent/);
  });

  test('a consent given for another case does not count', () => {
    repo.cases.insert({ id: 'case-2', kind: 'CANDIDATE', ownerId: 'owner-2', capCents: 50, createdAt: NOW });
    repo.consents.insert({
      id: 'c2',
      caseId: 'case-2',
      subject: 'candidate',
      scope: ['CONTRIBUTED_TO_REPO'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    expect(() => repo.lookups.insert(lookup('l1', 'claim-repo'))).toThrow(/consent/);
  });

  test('a consent revoked after planning stops the lookup before it is reserved or sent', () => {
    repo.consents.insert({
      id: 'c1',
      caseId: 'case-1',
      subject: 'candidate',
      scope: ['CONTRIBUTED_TO_REPO'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    repo.lookups.insert(lookup('l1', 'claim-repo'));
    repo.lookups.insert(lookup('l3', 'claim-repo'));
    running();
    reserve('l3');
    repo.consents.revoke('c1', NOW);
    // l1 cannot get its reserve (no consent), so it cannot be reserved either.
    expect(() =>
      db
        .prepare(
          "INSERT INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES ('r-l1', 'case-1', 'l1', 'RESERVE', 5, 'k-l1', ?)",
        )
        .run(NOW),
    ).toThrow(/consent/);
    expect(() => repo.lookups.setState('l1', 'PLANNED', 'RESERVED')).toThrow(/reserve in the ledger/);
    expect(() => repo.lookups.setState('l3', 'RESERVED', 'SENT')).toThrow(/consent/);
    expect(repo.lookups.get('l1')?.state).toBe('PLANNED');
    expect(repo.lookups.get('l3')?.state).toBe('RESERVED');
    // Stopping is still allowed without consent.
    expect(repo.lookups.setState('l1', 'PLANNED', 'SKIPPED')).toBe(true);
    expect(repo.lookups.setState('l3', 'RESERVED', 'SKIPPED')).toBe(true);
  });

  test('a lookup about a company needs no consent', () => {
    repo.lookups.insert(lookup('l2', 'claim-co'));
    expect(repo.lookups.get('l2')?.claimId).toBe('claim-co');
  });

  test('a consent scope must be a list of known claim types', () => {
    expect(() =>
      repo.consents.insert({
        id: 'c3',
        caseId: 'case-1',
        subject: 'candidate',
        scope: ['NOT_A_TYPE' as never],
        textVersion: 'v1',
        acceptedAt: NOW,
      }),
    ).toThrow(/scope/);
  });
});

describe('rows the schema refuses', () => {
  test('an unknown claim type', () => {
    expect(() =>
      repo.claims.insert({ id: 'x', caseId: 'case-1', type: 'NOT_A_TYPE' as never, subject: {}, textSpan: 'abc' }),
    ).toThrow();
  });

  test('a case with a negative cap, or spending above its cap', () => {
    expect(() => repo.cases.insert({ id: 'bad', kind: 'OFFER', ownerId: 'o', capCents: -1, createdAt: NOW })).toThrow();
    expect(() => db.prepare("UPDATE cases SET spent_cents = 51 WHERE id = 'case-1'").run()).toThrow();
  });

  test('a state that is not in the state list', () => {
    expect(() => db.prepare("UPDATE cases SET state = 'PAID' WHERE id = 'case-1'").run()).toThrow();
    expect(() => db.prepare("UPDATE claims SET state = 'TRUE' WHERE id = 'claim-co'").run()).toThrow();
  });

  test('a claim for a case that does not exist', () => {
    expect(() =>
      repo.claims.insert({ id: 'y', caseId: 'nope', type: 'COMPANY_EXISTS', subject: {}, textSpan: 'abc' }),
    ).toThrow();
  });
});

describe('state changes are compare-and-set', () => {
  test('a case moves only from the state the caller saw', () => {
    expect(repo.cases.setState('case-1', 'DRAFT', 'EXTRACTED')).toBe(true);
    expect(repo.cases.setState('case-1', 'DRAFT', 'EXTRACTED')).toBe(false);
    expect(repo.cases.get('case-1')?.state).toBe('EXTRACTED');
  });

  test('a transition the state machine refuses is not written', () => {
    expect(() => repo.cases.setState('case-1', 'DRAFT', 'DONE')).toThrow(/DRAFT.*DONE/);
    expect(repo.cases.get('case-1')?.state).toBe('DRAFT');
  });

  test('claims and lookups behave the same way', () => {
    repo.lookups.insert(lookup('l2', 'claim-co'));
    running();
    db.prepare(
      "INSERT INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES ('r-l2', 'case-1', 'l2', 'RESERVE', 5, 'k-l2', ?)",
    ).run(NOW);
    expect(repo.lookups.setState('l2', 'PLANNED', 'RESERVED')).toBe(true);
    expect(repo.lookups.setState('l2', 'PLANNED', 'RESERVED')).toBe(false);
    expect(() => repo.lookups.setState('l2', 'RESERVED', 'OK')).toThrow();
    expect(repo.claims.setState('claim-co', 'EXTRACTED', 'CHECKING')).toBe(true);
    expect(repo.claims.listByCase('case-1').map((claim) => [claim.id, claim.state])).toEqual([
      ['claim-co', 'CHECKING'],
      ['claim-repo', 'EXTRACTED'],
    ]);
  });
});

describe('records that must not be rewritten', () => {
  test('a consent cannot have its scope widened after it was given', () => {
    repo.consents.insert({
      id: 'c1',
      caseId: 'case-1',
      subject: 'candidate',
      scope: ['EMPLOYER_EXISTED_IN_PERIOD'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    expect(() =>
      db.prepare(`UPDATE consents SET scope_json = '["CONTRIBUTED_TO_REPO"]' WHERE id = 'c1'`).run(),
    ).toThrow(/only be revoked/);
    expect(() => repo.lookups.insert(lookup('l1', 'claim-repo'))).toThrow(/consent/);
  });

  test('a revoked consent cannot be brought back, and revoking twice changes nothing', () => {
    repo.consents.insert({
      id: 'c1',
      caseId: 'case-1',
      subject: 'candidate',
      scope: ['CONTRIBUTED_TO_REPO'],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
    expect(repo.consents.revoke('c1', NOW)).toBe(true);
    expect(repo.consents.revoke('c1', '2027-01-01T00:00:00.000Z')).toBe(false);
    expect(repo.consents.get('c1')?.revokedAt).toBe(NOW);
    expect(() => db.prepare("UPDATE consents SET revoked_at = NULL WHERE id = 'c1'").run()).toThrow(/only be revoked/);
  });
});
