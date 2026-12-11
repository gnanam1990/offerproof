// One real run of the claim extractor graph on the invented sample offer. It costs SERV credit, so it runs only
// when asked for:
//   SERV_LIVE=1 SERV_KEY_FILE=/path/to/serv.key SERV_GRAPH_CLAIMS=gr_... pnpm vitest run packages/serv/test/live.test.ts
// It writes the response body and the kept claims next to the sample (spike S3). The key is never written.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createGraphClient, extractClaims, readServKey, type FetchLike } from '../src/index.js';
import { ids, memoryStore } from './helpers.js';

const sample = (name: string) => new URL(`../../../graphs/claim-extractor/samples/${name}`, import.meta.url);
// A run already on record is not paid for again: delete the recorded file to run once more.
const live = process.env.SERV_LIVE === '1' && !existsSync(sample('offer-fake-number.recorded.json'));

test.skipIf(!live)(
  'a real run of the claim extractor returns claims that pass the schema and the filter',
  async () => {
    const input = JSON.parse(readFileSync(sample('offer-fake-number.input.json'), 'utf8')) as {
      kind: 'OFFER';
      text: string;
    };
    const bodies: unknown[] = [];
    const recording: FetchLike = async (url, init) => {
      const response = await fetch(url, init);
      const text = await response.clone().text();
      try {
        bodies.push(JSON.parse(text) as unknown);
      } catch {
        bodies.push({ not_json: text.slice(0, 2000) });
      }
      return response;
    };
    const key = readServKey(String(process.env.SERV_KEY_FILE));
    const store = memoryStore();
    const result = await extractClaims({
      client: createGraphClient({ key, fetch: recording }),
      store,
      graphId: String(process.env.SERV_GRAPH_CLAIMS),
      text: input.text,
      kind: input.kind,
      caseId: null,
      newId: ids,
      now: () => new Date().toISOString(),
    });
    const record =
      JSON.stringify(
        { recorded_at: new Date().toISOString(), result, runs: store.runs, response_bodies: bodies },
        null,
        2,
      ) + '\n';
    expect(record.includes(key.reveal())).toBe(false);
    writeFileSync(sample('offer-fake-number.recorded.json'), record);
    expect(result.ok).toBe(true);
    expect(result.ok && result.claims.length).toBeGreaterThan(0);
  },
  180_000,
);
