// Graph runs: the cache of valid outputs, and what happens to them when their case is deleted.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { NOW, world, type World } from './helpers.js';

let w: World;
beforeEach(() => {
  w = world();
});
afterEach(() => w.db.close());

const record = (over: Partial<Parameters<World['repo']['graphRuns']['record']>[0]> = {}) =>
  w.repo.graphRuns.record({
    id: 'run-1',
    graphId: 'gr_claims01',
    inputDigest: 'a'.repeat(64),
    requestId: 'req-1',
    output: { claims: [] },
    valid: true,
    latencyMs: 120,
    at: NOW,
    caseId: 'case-1',
    ...over,
  });

test('a valid run is found by graph and input digest', () => {
  record();
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toEqual({
    requestId: 'req-1',
    output: { claims: [] },
  });
  expect(w.repo.graphRuns.findValid('gr_other001', 'a'.repeat(64), 'case-1')).toBeNull();
  expect(w.repo.graphRuns.findValid('gr_claims01', 'b'.repeat(64), 'case-1')).toBeNull();
});

test('a run is found only for the case it was made for', () => {
  w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'owner-2', capCents: 50, createdAt: NOW });
  record();
  record({ id: 'run-2', caseId: null, requestId: 'req-none' });
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-2')).toBeNull();
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), null)).toMatchObject({ requestId: 'req-none' });
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toMatchObject({ requestId: 'req-1' });
});

test('a run that was not valid is on record and is never found', () => {
  record({ valid: false, output: null });
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toBeNull();
  expect(w.db.prepare('SELECT valid, output_json, request_id FROM graph_runs').all()).toEqual([
    { valid: 0, output_json: null, request_id: 'req-1' },
  ]);
});

test('the newest valid run wins', () => {
  record({ id: 'run-1', at: '2026-12-11T10:00:00.000Z', output: { n: 1 } });
  record({ id: 'run-2', at: '2026-12-11T11:00:00.000Z', output: { n: 2 }, requestId: 'req-2' });
  record({ id: 'run-3', at: '2026-12-11T12:00:00.000Z', output: null, valid: false, requestId: 'req-3' });
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toEqual({
    requestId: 'req-2',
    output: { n: 2 },
  });
});

test('a run without a case is allowed, and a run for an unknown case is refused', () => {
  record({ caseId: null });
  expect(() => record({ id: 'run-2', caseId: 'no-such-case' })).toThrow(/FOREIGN KEY/i);
});

test('a valid run needs an output, and an invalid one must not keep one', () => {
  expect(() => record({ valid: true, output: null })).toThrow();
  expect(() => record({ id: 'run-2', valid: false, output: { claims: [] } })).toThrow();
});

test('deleting a case removes the outputs of its runs and keeps the request ids', () => {
  record();
  record({ id: 'run-2', caseId: null, inputDigest: 'c'.repeat(64) });
  w.db.prepare("UPDATE cases SET state = 'DELETED', deleted_at = ? WHERE id = 'case-1'").run(NOW);
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toBeNull();
  expect(w.db.prepare('SELECT id, request_id, output_json, valid FROM graph_runs ORDER BY id').all()).toEqual([
    { id: 'run-1', request_id: 'req-1', output_json: null, valid: 0 },
    { id: 'run-2', request_id: 'req-1', output_json: '{"claims":[]}', valid: 1 },
  ]);
});

test('the output of a run cannot be rewritten', () => {
  record();
  expect(w.refused(`UPDATE graph_runs SET output_json = '{"claims":[1]}' WHERE id = 'run-1'`)).toMatch(/graph run/);
  expect(w.refused(`UPDATE graph_runs SET request_id = 'other' WHERE id = 'run-1'`)).toMatch(/graph run/);
});

test('a run cannot be replaced or deleted with plain SQL', () => {
  record();
  const forged = `INTO graph_runs (id, graph_id, input_digest, request_id, output_json, valid, latency_ms, at, case_id)
    VALUES ('run-1', 'gr_claims01', '${'a'.repeat(64)}', 'forged', '{"claims":["forged"]}', 1, 1, '${NOW}', 'case-1')`;
  expect(w.refused(`INSERT OR REPLACE ${forged}`)).toMatch(/inserted once/);
  expect(w.refused(`REPLACE ${forged}`)).toMatch(/inserted once/);
  expect(w.refused(`INSERT ${forged}`)).toMatch(/inserted once|UNIQUE|PRIMARY/i);
  expect(w.refused(`DELETE FROM graph_runs WHERE id = 'run-1'`)).toMatch(/never deleted/);
  expect(w.refused(`UPDATE graph_runs SET case_id = NULL WHERE id = 'run-1'`)).toMatch(/graph run/);
  expect(w.refused(`UPDATE OR REPLACE graph_runs SET valid = 1, output_json = '{}' WHERE id = 'run-1'`)).toMatch(
    /graph run/,
  );
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toEqual({
    requestId: 'req-1',
    output: { claims: [] },
  });
});

test('a deleted case takes no new output, and a run without one is still recorded for it', () => {
  w.db.prepare("UPDATE cases SET state = 'DELETED', deleted_at = ? WHERE id = 'case-1'").run(NOW);
  expect(() => record()).toThrow(/deleted case takes no output/);
  record({ id: 'run-2', valid: false, output: null });
  expect(w.repo.graphRuns.findValid('gr_claims01', 'a'.repeat(64), 'case-1')).toBeNull();
});

test('an output that is the JSON value null is not an output', () => {
  expect(
    w.refused(
      `INSERT INTO graph_runs (id, graph_id, input_digest, output_json, valid, latency_ms, at) VALUES ('n', 'gr_claims01', 'd', 'null', 1, 1, '${NOW}')`,
    ),
  ).toMatch(/exactly when it is valid/);
});
