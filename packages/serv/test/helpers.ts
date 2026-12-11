import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GraphRunRecord, GraphRunStore } from '../src/index.js';

export const KEY_TEXT = 'serv-test-key-0123456789abcdef';
export const GRAPH = 'gr_claims01';

/** Writes a key file with the given mode and returns its path. */
export function keyFile(content = KEY_TEXT + '\n', mode = 0o600): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'offerproof-serv-')), 'serv.key');
  writeFileSync(file, content);
  chmodSync(file, mode);
  return file;
}

export interface Sent {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** A transport that answers from a list, one answer per call, and remembers what was sent. */
export function transport(answers: (Response | Error | (() => Response | Promise<Response>))[]) {
  const sent: Sent[] = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    sent.push({ url, init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    const answer = answers[sent.length - 1];
    if (answer === undefined) throw new Error('The test transport was called more often than it has answers');
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer() : answer;
  };
  return { fetch, sent };
}

/** A completed graph run whose text is the given value. */
export function completed(output: unknown, requestId = 'req-1', init: ResponseInit = {}): Response {
  const text = typeof output === 'string' ? output : JSON.stringify(output);
  return new Response(
    JSON.stringify({
      id: 'resp_1',
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    }),
    { status: 200, headers: { 'content-type': 'application/json', 'x-openserv-request-id': requestId }, ...init },
  );
}

export function memoryStore(): GraphRunStore & { runs: GraphRunRecord[] } {
  const runs: GraphRunRecord[] = [];
  return {
    runs,
    findValid: (graphId, inputDigest, caseId) => {
      const run = runs.findLast(
        (r) => r.graphId === graphId && r.inputDigest === inputDigest && r.caseId === caseId && r.valid,
      );
      return run ? { requestId: run.requestId, output: run.output } : null;
    },
    record: (run) => void runs.push(run),
  };
}

let counter = 0;
export const ids = (): string => `run-${(counter += 1)}`;
export const AT = '2026-12-11T10:00:00.000Z';
