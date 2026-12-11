// Money rules the database enforces on its own: the cap, one reserve per lookup, settle-what-was-reserved,
// append-only entries, and spent_cents that follows the captures.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { world, type World } from './helpers.js';

let w: World;
beforeEach(() => {
  w = world();
  w.plan('l1', 'claim-co');
  w.plan('l2', 'claim-co');
});
afterEach(() => w.db.close());

const spent = () => w.repo.cases.get('case-1')?.spentCents;

test('money is not reserved before the case is running', () => {
  expect(() => w.entry('RESERVE', 'e1', 'l1', 5)).toThrow(/running case/);
});

test('one reserve per lookup, even under another key', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5);
  expect(() => w.entry('RESERVE', 'e2', 'l1', 5, 'another-key')).toThrow(/already exists/);
});

test('reserves of a case never add up to more than its cap', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 40);
  expect(() => w.entry('RESERVE', 'e2', 'l2', 11)).toThrow(/cap/);
  w.entry('RESERVE', 'e2', 'l2', 10);
});

test('a released reserve frees room under the cap; a captured one does not', () => {
  w.run('case-1');
  w.plan('l3', 'claim-co');
  w.entry('RESERVE', 'e1', 'l1', 30);
  w.entry('CAPTURE', 'e2', 'l1', 30);
  expect(() => w.entry('RESERVE', 'e3', 'l2', 21)).toThrow(/cap/);
  w.entry('RESERVE', 'e3', 'l2', 20);
  w.entry('RELEASE', 'e4', 'l2', 20);
  w.entry('RESERVE', 'e5', 'l3', 20);
});

test('a capture or a release needs a reserve of the same lookup and cannot exceed it', () => {
  w.run('case-1');
  expect(() => w.entry('CAPTURE', 'e0', 'l1', 1)).toThrow(/needs a reserve/);
  expect(() => w.entry('RELEASE', 'e0', 'l1', 1)).toThrow(/needs a reserve/);
  w.entry('RESERVE', 'e1', 'l1', 5);
  expect(() => w.entry('CAPTURE', 'e2', 'l1', 6)).toThrow(/needs a reserve/);
  w.entry('CAPTURE', 'e2', 'l1', 3);
  expect(() => w.entry('RELEASE', 'e3', 'l1', 3)).toThrow(/needs a reserve/);
  w.entry('RELEASE', 'e3', 'l1', 2);
});

test('a lookup is captured once, whatever key is used', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5);
  w.entry('CAPTURE', 'e2', 'l1', 2);
  expect(() => w.entry('CAPTURE', 'e3', 'l1', 2, 'another-key')).toThrow(/already exists/);
  expect(spent()).toBe(2);
});

test('an idempotency key belongs to one lookup', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5, 'shared');
  expect(() => w.entry('RESERVE', 'e2', 'l2', 5, 'shared')).toThrow(/already exists|one lookup/);
  w.entry('RESERVE', 'e2', 'l2', 5, 'own');
  expect(() => w.entry('CAPTURE', 'e3', 'l2', 5, 'shared')).toThrow(/one lookup/);
});

test('an entry cannot be booked to another case', () => {
  w.repo.cases.insert({
    id: 'case-2',
    kind: 'OFFER',
    ownerId: 'o',
    capCents: 50,
    createdAt: '2026-12-11T10:00:00.000Z',
  });
  w.run('case-1');
  w.run('case-2');
  expect(() => w.entry('RESERVE', 'e1', 'l1', 5, 'k', 'case-2')).toThrow(/case of its lookup/);
});

test('zero, negative and absurd amounts are refused', () => {
  w.run('case-1');
  for (const cents of [0, -1, 100000001]) expect(() => w.entry('RESERVE', 'e1', 'l1', cents)).toThrow();
});

test('entries cannot be changed, deleted or replaced', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5);
  expect(w.refused("UPDATE ledger SET cents = 1 WHERE id = 'e1'")).toMatch(/never changed/);
  expect(w.refused("DELETE FROM ledger WHERE id = 'e1'")).toMatch(/never deleted/);
  expect(
    w.refused(
      "INSERT OR REPLACE INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES ('e1', 'case-1', 'l1', 'RESERVE', 1, 'key-l1', 'x')",
    ),
  ).toMatch(/already exists/);
  expect(
    w.refused(
      "INSERT OR REPLACE INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES ('e9', 'case-1', 'l1', 'RESERVE', 1, 'k9', 'x')",
    ),
  ).toMatch(/already exists/);
  expect(w.db.prepare('SELECT id, cents FROM ledger').all()).toEqual([{ id: 'e1', cents: 5 }]);
});

test('spent_cents is the sum of the captures and cannot be set by hand', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5);
  w.entry('RESERVE', 'e2', 'l2', 7);
  expect(spent()).toBe(0);
  w.entry('CAPTURE', 'e3', 'l1', 5);
  w.entry('CAPTURE', 'e4', 'l2', 6);
  expect(spent()).toBe(11);
  expect(w.refused("UPDATE cases SET spent_cents = 0 WHERE id = 'case-1'")).toMatch(/follows the ledger/);
  expect(w.refused("UPDATE cases SET spent_cents = 12 WHERE id = 'case-1'")).toMatch(/follows the ledger/);
});

test('the cap can change before approval and not after', () => {
  w.db.exec("UPDATE cases SET cap_cents = 60 WHERE id = 'case-1'");
  w.run('case-1');
  expect(w.refused("UPDATE cases SET cap_cents = 1000000 WHERE id = 'case-1'")).toMatch(/cap cannot change/);
});

test('a cap too large to read back is refused', () => {
  expect(() =>
    w.repo.cases.insert({ id: 'big', kind: 'OFFER', ownerId: 'o', capCents: 2 ** 60, createdAt: 'x' }),
  ).toThrow();
  expect(() =>
    w.repo.cases.insert({ id: 'big', kind: 'OFFER', ownerId: 'o', capCents: 1.5, createdAt: 'x' }),
  ).toThrow();
});

test('money is not reserved for a person lookup after consent is revoked', () => {
  w.repo.consents.insert({
    id: 'c1',
    caseId: 'case-1',
    subject: 'candidate',
    scope: ['CONTRIBUTED_TO_REPO'],
    textVersion: 'v1',
    acceptedAt: 'x',
  });
  w.plan('lp', 'claim-repo');
  w.run('case-1');
  w.repo.consents.revoke('c1', 'y');
  expect(() => w.entry('RESERVE', 'e1', 'lp', 5)).toThrow(/consent/);
});

test('a case is not deleted while a lookup can still cost money, even after it failed', () => {
  w.run('case-1');
  w.reserve('l1');
  w.repo.lookups.setState('l1', 'RESERVED', 'SENT');
  w.repo.cases.setState('case-1', 'RUNNING', 'FAILED');
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/must settle/);
  w.repo.lookups.setState('l1', 'SENT', 'UNKNOWN');
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/must settle/);
  w.repo.lookups.setState('l1', 'UNKNOWN', 'OK');
  // The lookup is settled but 2 of its 5 reserved cents are neither captured nor released yet.
  w.entry('CAPTURE', 'cap', 'l1', 3);
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/must settle/);
  w.entry('RELEASE', 'rel', 'l1', 2);
  expect(w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toBe(true);
  expect(() => w.entry('CAPTURE', 'late', 'l1', 1, 'late-key')).toThrow();
});

test('a lookup is reserved or sent only in a running case, with its reserve in the ledger', () => {
  expect(() => w.repo.lookups.setState('l1', 'PLANNED', 'RESERVED')).toThrow(/running case/);
  w.run('case-1');
  expect(() => w.repo.lookups.setState('l1', 'PLANNED', 'RESERVED')).toThrow(/reserve in the ledger/);
  w.reserve('l1');
  w.repo.cases.setState('case-1', 'RUNNING', 'FAILED');
  expect(() => w.repo.lookups.setState('l1', 'RESERVED', 'SENT')).toThrow(/running case/);
  expect(w.repo.lookups.setState('l1', 'RESERVED', 'SKIPPED')).toBe(true);
});
