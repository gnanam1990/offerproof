// The graph run store of the database does what the client's cache expects.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { createRepositories, migrate, openDatabase, type Database, type Repositories } from '@offerproof/db';
import { createGraphClient, readServKey, runGraph } from '../src/index.js';
import { AT, completed, GRAPH, ids, keyFile, transport } from './helpers.js';

let db: Database;
let repo: Repositories;
beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db);
  repo = createRepositories(db);
  repo.cases.insert({ id: 'case-1', kind: 'OFFER', ownerId: 'owner-1', capCents: 50, createdAt: AT });
});
afterEach(() => db.close());

const Output = z.strictObject({ answer: z.number() });
const parse = (value: unknown) => {
  const result = Output.safeParse(value);
  return result.success ? result.data : null;
};

test('a run is stored once and the second call is served from the database', async () => {
  const t = transport([completed({ answer: 4 }, 'req-db')]);
  const client = createGraphClient({ key: readServKey(keyFile()), fetch: t.fetch });
  const run = () =>
    runGraph({
      client,
      store: repo.graphRuns,
      graphId: GRAPH,
      input: { q: 1 },
      parse,
      caseId: 'case-1',
      newId: ids,
      now: () => AT,
    });
  expect(await run()).toMatchObject({ ok: true, cached: false, requestId: 'req-db' });
  expect(await run()).toEqual({ ok: true, cached: true, stored: true, requestId: 'req-db', output: { answer: 4 } });
  expect(t.sent).toHaveLength(1);
  expect(db.prepare('SELECT graph_id, request_id, valid, case_id FROM graph_runs').all()).toEqual([
    { graph_id: GRAPH, request_id: 'req-db', valid: 1, case_id: 'case-1' },
  ]);
});
