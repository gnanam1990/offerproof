// Money rules the database enforces on its own: the cap, one reserve per lookup, settle-what-was-reserved,
// append-only entries, and spent_cents that follows the captures.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { NOW, world, type World } from './helpers.js';

let w: World;
beforeEach(() => {
  w = world();
  w.plan('l1', 'claim-co');
  w.plan('l2', 'claim-co');
});
afterEach(() => w.db.close());

const spent = () => w.repo.cases.get('case-1')?.spentCents;
const state = (id: string) => w.repo.lookups.get(id)?.state;

test('money is not reserved before the case is running', () => {
  expect(() => w.entry('RESERVE', 'e1', 'l1', 5)).toThrow(/running case/);
});

test('money is not reserved for a lookup that is past planning', () => {
  w.run('case-1');
  w.repo.lookups.setState('l1', 'PLANNED', 'SKIPPED');
  expect(() => w.entry('RESERVE', 'e1', 'l1', 5)).toThrow(/planned lookup/);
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
  w.send('l1', 30);
  w.entry('CAPTURE', 'e2', 'l1', 30);
  expect(() => w.entry('RESERVE', 'e3', 'l2', 21)).toThrow(/cap/);
  w.reserve('l2', 20);
  w.repo.lookups.setState('l2', 'RESERVED', 'SKIPPED');
  w.entry('RELEASE', 'e4', 'l2', 20);
  w.entry('RESERVE', 'e5', 'l3', 20);
});

test('a capture or a release needs a reserve of the same lookup and cannot exceed it', () => {
  w.run('case-1');
  expect(() => w.entry('RELEASE', 'e0', 'l1', 1)).toThrow(/what is left|needs a reserve/);
  w.send('l1', 5);
  w.repo.lookups.setState('l1', 'SENT', 'OK');
  expect(() => w.entry('CAPTURE', 'e2', 'l1', 6)).toThrow(/needs a reserve/);
  w.entry('CAPTURE', 'e2', 'l1', 3);
  expect(() => w.entry('RELEASE', 'e3', 'l1', 3)).toThrow(/what is left|needs a reserve/);
  expect(() => w.entry('RELEASE', 'e3', 'l1', 1)).toThrow(/what is left|needs a reserve/);
  w.entry('RELEASE', 'e3', 'l1', 2);
});

test('money is captured only for a lookup that was sent', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5);
  expect(() => w.entry('CAPTURE', 'e2', 'l1', 5)).toThrow(/was sent/);
  w.repo.lookups.setState('l1', 'PLANNED', 'RESERVED');
  expect(() => w.entry('CAPTURE', 'e2', 'l1', 5)).toThrow(/was sent/);
  w.repo.lookups.setState('l1', 'RESERVED', 'SKIPPED');
  expect(() => w.entry('CAPTURE', 'e2', 'l1', 5)).toThrow(/was sent/);
  expect(spent()).toBe(0);
});

test('money in flight cannot be released, so two calls never fly on one cap', () => {
  w.run('case-1');
  w.send('l1', 50);
  expect(() => w.entry('RELEASE', 'e2', 'l1', 50)).toThrow(/no longer on its way/);
  expect(() => w.entry('RESERVE', 'e3', 'l2', 50)).toThrow(/cap/);
  w.repo.lookups.setState('l1', 'SENT', 'UNKNOWN');
  expect(() => w.entry('RELEASE', 'e2', 'l1', 50)).toThrow(/no longer on its way/);
  w.repo.lookups.setState('l1', 'UNKNOWN', 'SOURCE_ERROR');
  w.entry('RELEASE', 'e2', 'l1', 50);
  w.send('l2', 50);
});

test('a lookup whose reserve was released cannot be sent', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 30);
  w.entry('RELEASE', 'e2', 'l1', 30);
  expect(() => w.repo.lookups.setState('l1', 'PLANNED', 'RESERVED')).toThrow(/reserve in the ledger/);
  expect(state('l1')).toBe('PLANNED');
});

test('a lookup is captured once, whatever key is used', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.entry('CAPTURE', 'e2', 'l1', 2);
  expect(() => w.entry('CAPTURE', 'e3', 'l1', 2, 'another-key')).toThrow(/already exists/);
  expect(spent()).toBe(2);
});

test('an idempotency key belongs to one lookup', () => {
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'l1', 5, 'shared');
  expect(() => w.entry('RESERVE', 'e2', 'l2', 5, 'shared')).toThrow(/one lookup/);
});

test('an entry cannot be booked to another case', () => {
  w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 50, createdAt: NOW });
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
  w.send('l1', 5);
  const replace = (values: string) =>
    w.refused(
      `INSERT OR REPLACE INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES (${values}, 'x')`,
    );
  expect(w.refused("UPDATE ledger SET cents = 1 WHERE id = 'reserve-l1'")).toMatch(/never changed/);
  expect(w.refused("DELETE FROM ledger WHERE id = 'reserve-l1'")).toMatch(/never deleted/);
  // Same id as the reserve, as an otherwise valid capture: without the id check it would replace the reserve.
  expect(replace("'reserve-l1', 'case-1', 'l1', 'CAPTURE', 5, 'other-key'")).toMatch(/already exists/);
  // A second reserve for the lookup under a new id and key.
  expect(replace("'e9', 'case-1', 'l1', 'RESERVE', 1, 'k9'")).toMatch(/already exists|planned lookup/);
  expect(w.db.prepare('SELECT id, cents FROM ledger').all()).toEqual([{ id: 'reserve-l1', cents: 5 }]);
});

test('no table has a hidden rowid a statement could name instead of the key', () => {
  w.run('case-1');
  w.send('l1', 5);
  expect(
    w.refused(
      "INSERT OR REPLACE INTO ledger (rowid, id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES ((SELECT rowid FROM ledger WHERE id = 'reserve-l1'), 'x', 'case-1', 'l1', 'RELEASE', 1, 'k1', 't')",
    ),
  ).toMatch(/rowid/);
  const tables = w.db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'",
    )
    .all();
  expect(tables.length).toBe(11);
  for (const table of tables) expect(String(table.sql), String(table.name)).toMatch(/WITHOUT ROWID/);
});

test('spent_cents is the sum of the captures and cannot be set by hand', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.send('l2', 7);
  expect(spent()).toBe(0);
  w.entry('CAPTURE', 'e3', 'l1', 5);
  w.entry('CAPTURE', 'e4', 'l2', 6);
  expect(spent()).toBe(11);
  expect(w.refused("UPDATE cases SET spent_cents = 0 WHERE id = 'case-1'")).toMatch(/follows the ledger/);
  expect(w.refused("UPDATE cases SET spent_cents = 12 WHERE id = 'case-1'")).toMatch(/follows the ledger/);
});

test('a case cannot be inserted with money already spent', () => {
  expect(
    w.refused(
      `INSERT INTO cases (id, kind, owner_id, cap_cents, spent_cents, created_at) VALUES ('c9', 'OFFER', 'o', 50, 5, '${NOW}')`,
    ),
  ).toMatch(/nothing spent/);
});

test('the cap can change before approval, not after, and not in the same statement as approval', () => {
  w.db.exec("UPDATE cases SET cap_cents = 60 WHERE id = 'case-1'");
  w.repo.cases.setState('case-1', 'DRAFT', 'EXTRACTED');
  w.repo.cases.setState('case-1', 'EXTRACTED', 'PLANNED');
  w.repo.cases.setState('case-1', 'PLANNED', 'AWAITING_APPROVAL');
  expect(w.refused("UPDATE cases SET state = 'RUNNING', cap_cents = 100000000 WHERE id = 'case-1'")).toMatch(
    /cap cannot change/,
  );
  w.repo.cases.setState('case-1', 'AWAITING_APPROVAL', 'RUNNING');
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

test('a lookup is reserved or sent only in a running case, with its reserve in the ledger', () => {
  expect(() => w.repo.lookups.setState('l1', 'PLANNED', 'RESERVED')).toThrow(/running case/);
  w.run('case-1');
  expect(() => w.repo.lookups.setState('l1', 'PLANNED', 'RESERVED')).toThrow(/reserve in the ledger/);
  w.reserve('l1');
  w.repo.cases.setState('case-1', 'RUNNING', 'FAILED');
  expect(() => w.repo.lookups.setState('l1', 'RESERVED', 'SENT')).toThrow(/running case/);
  expect(w.repo.lookups.setState('l1', 'RESERVED', 'SKIPPED')).toBe(true);
});

test('a case is not done or deleted while a lookup is on its way', () => {
  w.run('case-1');
  w.send('l1', 5);
  expect(() => w.repo.cases.setState('case-1', 'RUNNING', 'DONE')).toThrow(/must settle/);
  w.repo.cases.setState('case-1', 'RUNNING', 'FAILED');
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/must settle/);
  // Fully captured, so the only thing still open is the lookup itself, now of unknown outcome.
  w.repo.lookups.setState('l1', 'SENT', 'UNKNOWN');
  w.entry('CAPTURE', 'cap', 'l1', 5);
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/lookups must settle/);
  w.repo.lookups.setState('l1', 'UNKNOWN', 'OK');
  expect(w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toBe(true);
});

test('a case is not done or deleted while part of a reserve is neither captured nor released', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.repo.lookups.setState('l1', 'SENT', 'OK');
  w.entry('CAPTURE', 'cap', 'l1', 3);
  expect(() => w.repo.cases.setState('case-1', 'RUNNING', 'DONE')).toThrow(/reserves must settle/);
  w.entry('RELEASE', 'rel', 'l1', 2);
  expect(w.repo.cases.setState('case-1', 'RUNNING', 'DONE')).toBe(true);
  expect(w.repo.cases.setState('case-1', 'DONE', 'DELETED')).toBe(true);
  expect(() => w.entry('CAPTURE', 'late', 'l1', 1, 'late-key')).toThrow();
});

test('a state set to NULL with a replace statement does not reset a row to its start state', () => {
  w.run('case-1');
  w.send('l1', 50);
  w.repo.claims.setState('claim-co', 'EXTRACTED', 'CHECKING');
  for (const table of ['lookups', 'cases', 'claims'])
    expect(w.refused(`UPDATE OR REPLACE ${table} SET state = NULL`), table).toMatch(/state machine/);
  expect(state('l1')).toBe('SENT');
  expect(w.repo.cases.get('case-1')?.state).toBe('RUNNING');
  expect(w.refused("UPDATE OR REPLACE cases SET spent_cents = NULL WHERE id = 'case-1'")).toMatch(/follows the ledger/);
});

test('a lookup that came back OK is captured before anything is released', () => {
  w.run('case-1');
  w.send('l1', 50);
  w.repo.lookups.setState('l1', 'SENT', 'OK');
  expect(() => w.entry('RELEASE', 'e1', 'l1', 50)).toThrow(/captured before/);
  w.entry('CAPTURE', 'e2', 'l1', 50);
});

test('a lookup that ended in a source error can be captured or released', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.send('l2', 5);
  w.repo.lookups.setState('l1', 'SENT', 'SOURCE_ERROR');
  w.repo.lookups.setState('l2', 'SENT', 'SOURCE_ERROR');
  w.entry('CAPTURE', 'e1', 'l1', 5);
  w.entry('RELEASE', 'e2', 'l2', 5);
  expect(spent()).toBe(5);
});

test('a reserved lookup keeps its money until it is skipped', () => {
  w.run('case-1');
  w.reserve('l1');
  expect(() => w.entry('RELEASE', 'e1', 'l1', 5)).toThrow(/no longer on its way/);
});

test('the cap of one case is not used up by another case', () => {
  w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 50, createdAt: NOW });
  w.repo.claims.insert({ id: 'k2', caseId: 'case-2', type: 'COMPANY_EXISTS', subject: {}, textSpan: 'x' });
  w.plan('m1', 'k2');
  w.run('case-1');
  w.run('case-2');
  w.entry('RESERVE', 'e1', 'm1', 40, 'key-m1', 'case-2');
  w.entry('RESERVE', 'e2', 'l1', 40);
});

test('a sent lookup blocks done and deleted even when its reserve is fully captured', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.entry('CAPTURE', 'e1', 'l1', 5);
  expect(() => w.repo.cases.setState('case-1', 'RUNNING', 'DONE')).toThrow(/lookups must settle/);
  w.repo.cases.setState('case-1', 'RUNNING', 'FAILED');
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/lookups must settle/);
});

test('an unsettled reserve blocks deleting a failed case', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.repo.lookups.setState('l1', 'SENT', 'OK');
  w.entry('CAPTURE', 'e1', 'l1', 3);
  w.repo.cases.setState('case-1', 'RUNNING', 'FAILED');
  expect(() => w.repo.cases.setState('case-1', 'FAILED', 'DELETED')).toThrow(/reserves must settle/);
});

test('consent is checked again at RESERVED, and must name the claim type', () => {
  const give = (id: string, scope: 'CONTRIBUTED_TO_REPO' | 'EMPLOYER_EXISTED_IN_PERIOD') =>
    w.repo.consents.insert({
      id,
      caseId: 'case-1',
      subject: 'candidate',
      scope: [scope],
      textVersion: 'v1',
      acceptedAt: NOW,
    });
  give('c1', 'CONTRIBUTED_TO_REPO');
  give('c2', 'EMPLOYER_EXISTED_IN_PERIOD');
  w.plan('lp', 'claim-repo');
  w.run('case-1');
  w.entry('RESERVE', 'e1', 'lp', 5);
  w.repo.consents.revoke('c1', NOW);
  // c2 is still live but is about something else.
  expect(() => w.repo.lookups.setState('lp', 'PLANNED', 'RESERVED')).toThrow(/consent/);
});

test('nothing is captured after the reserve was released', () => {
  w.run('case-1');
  w.send('l1', 20);
  w.repo.lookups.setState('l1', 'SENT', 'SOURCE_ERROR');
  w.entry('RELEASE', 'e1', 'l1', 20);
  expect(() => w.entry('CAPTURE', 'e2', 'l1', 5)).toThrow(/needs a reserve/);
  expect(spent()).toBe(0);
});

test('the capture of another lookup does not count as the capture of this one', () => {
  w.run('case-1');
  w.send('l1', 5);
  w.send('l2', 5);
  w.repo.lookups.setState('l1', 'SENT', 'OK');
  w.repo.lookups.setState('l2', 'SENT', 'OK');
  w.entry('CAPTURE', 'e1', 'l2', 5);
  expect(() => w.entry('RELEASE', 'e2', 'l1', 5)).toThrow(/captured before/);
});
