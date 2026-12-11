// T-007: an output that fails the schema is retried once, then returns a typed failure.
// T-008: the same input digest makes no second network call.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { canonicalJson, createGraphClient, inputDigest, readServKey, runGraph } from '../src/index.js';
import { AT, completed, GRAPH, ids, keyFile, memoryStore, transport } from './helpers.js';

const Output = z.strictObject({ answer: z.number() });
const parse = (value: unknown) => {
  const result = Output.safeParse(value);
  return result.success ? result.data : null;
};
const setup = (answers: Parameters<typeof transport>[0]) => {
  const t = transport(answers);
  const store = memoryStore();
  const client = createGraphClient({ key: readServKey(keyFile()), fetch: t.fetch });
  const run = (input: unknown, graphId = GRAPH, caseId: string | null = 'case-1') =>
    runGraph({ client, store, graphId, input, parse, caseId, newId: ids, now: () => AT });
  return { ...t, store, run };
};

describe('T-007: schema failures', () => {
  test('a good answer after a bad one is accepted, and both runs are on record', async () => {
    const { run, sent, store } = setup([completed({ answer: 'four' }, 'req-1'), completed({ answer: 4 }, 'req-2')]);
    expect(await run({ q: 1 })).toEqual({ ok: true, output: { answer: 4 }, requestId: 'req-2', cached: false });
    expect(sent).toHaveLength(2);
    expect(sent[1]?.body).toEqual(sent[0]?.body);
    expect(store.runs.map((r) => [r.requestId, r.valid, r.output])).toEqual([
      ['req-1', false, null],
      ['req-2', true, { answer: 4 }],
    ]);
    expect(store.runs.every((r) => r.caseId === 'case-1' && r.at === AT && r.graphId === GRAPH)).toBe(true);
  });

  test('two bad answers give a typed failure and no third call', async () => {
    const { run, sent, store } = setup([
      completed('not json at all', 'req-1'),
      completed({ answer: 4, extra: 1 }, 'req-2'),
    ]);
    expect(await run({ q: 1 })).toEqual({ ok: false, code: 'SCHEMA_INVALID', requestId: 'req-2' });
    expect(sent).toHaveLength(2);
    expect(store.runs.map((r) => r.valid)).toEqual([false, false]);
  });

  test('an answer wrapped in a code fence is read', async () => {
    const { run } = setup([completed('```json\n{"answer": 7}\n```')]);
    expect(await run({ q: 2 })).toMatchObject({ ok: true, output: { answer: 7 } });
  });

  test('a transport failure is not retried, and is on record without an output', async () => {
    const { run, sent, store } = setup([
      new Response('no', { status: 402, headers: { 'x-openserv-request-id': 'req-x' } }),
    ]);
    expect(await run({ q: 3 })).toEqual({ ok: false, code: 'CREDITS_EXHAUSTED', requestId: 'req-x' });
    expect(sent).toHaveLength(1);
    expect(store.runs).toMatchObject([{ requestId: 'req-x', valid: false, output: null }]);
  });
});

describe('T-008: the cache', () => {
  test('the same input makes no second network call', async () => {
    const { run, sent, store } = setup([completed({ answer: 4 }, 'req-1')]);
    const first = await run({ a: 1, b: [1, 2] });
    const second = await run({ b: [1, 2], a: 1 });
    expect(first).toEqual({ ok: true, output: { answer: 4 }, requestId: 'req-1', cached: false });
    expect(second).toEqual({ ok: true, output: { answer: 4 }, requestId: 'req-1', cached: true });
    expect(sent).toHaveLength(1);
    expect(store.runs).toHaveLength(1);
  });

  test('a different input, or the same input for another graph, is a new call', async () => {
    const { run, sent } = setup([completed({ answer: 1 }), completed({ answer: 2 }), completed({ answer: 3 })]);
    await run({ a: 1 });
    await run({ a: 2 });
    await run({ a: 1 }, 'gr_other001');
    expect(sent).toHaveLength(3);
  });

  test('another case with the same input is a new call: one owner cannot tell that a document was seen before', async () => {
    const { run, sent } = setup([
      completed({ answer: 1 }, 'req-1'),
      completed({ answer: 1 }, 'req-2'),
      completed({ answer: 1 }, 'req-3'),
    ]);
    await run({ a: 1 }, GRAPH, 'case-1');
    expect(await run({ a: 1 }, GRAPH, 'case-2')).toMatchObject({ ok: true, cached: false, requestId: 'req-2' });
    expect(await run({ a: 1 }, GRAPH, null)).toMatchObject({ ok: true, cached: false, requestId: 'req-3' });
    expect(await run({ a: 1 }, GRAPH, 'case-2')).toMatchObject({ ok: true, cached: true, requestId: 'req-2' });
    expect(sent).toHaveLength(3);
  });

  test('a failed run is not served from the cache', async () => {
    const { run, sent } = setup([completed('bad'), completed('bad'), completed({ answer: 5 })]);
    expect((await run({ a: 1 })).ok).toBe(false);
    expect(await run({ a: 1 })).toMatchObject({ ok: true, cached: false, output: { answer: 5 } });
    expect(sent).toHaveLength(3);
  });

  test('a cached output that no longer fits the schema is asked for again', async () => {
    const { run, sent, store } = setup([completed({ answer: 6 })]);
    store.record({
      id: 'old',
      graphId: GRAPH,
      inputDigest: inputDigest({ a: 1 }),
      requestId: 'req-old',
      output: { answer: 'old shape' },
      valid: true,
      latencyMs: 1,
      at: AT,
      caseId: 'case-1',
    });
    expect(await run({ a: 1 })).toMatchObject({ ok: true, cached: false, output: { answer: 6 } });
    expect(sent).toHaveLength(1);
  });

  test('the digest does not depend on key order, and does depend on every value', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
    expect(inputDigest({ a: 1, b: 2 })).toBe(inputDigest({ b: 2, a: 1 }));
    expect(inputDigest({ a: 1, b: 2 })).toMatch(/^[0-9a-f]{64}$/);
    expect(inputDigest({ a: 1, b: 2 })).not.toBe(inputDigest({ a: 1, b: 3 }));
    expect(inputDigest({ a: [1, 2] })).not.toBe(inputDigest({ a: [2, 1] }));
    expect(inputDigest('1')).not.toBe(inputDigest(1));
  });
});
