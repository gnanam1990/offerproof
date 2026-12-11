import { createHash } from 'node:crypto';
import type { GraphClient, GraphFailureCode } from './client.js';

/** One graph run as it is kept. A run that was not valid keeps no output. */
export interface GraphRunRecord {
  id: string;
  graphId: string;
  inputDigest: string;
  requestId: string | null;
  output: unknown;
  valid: boolean;
  latencyMs: number;
  at: string;
  /** The case the run was made for, so its output goes when the case is deleted. */
  caseId: string | null;
}

/** Where runs are kept. The database's `graphRuns` repository is one; tests use a list in memory. */
export interface GraphRunStore {
  /** The newest valid run of this case for this graph and input, or null. Runs of other cases are not looked at. */
  findValid(
    graphId: string,
    inputDigest: string,
    caseId: string | null,
  ): { requestId: string | null; output: unknown } | null;
  record(run: GraphRunRecord): void;
}

/** JSON with object keys in sorted order, so two inputs with the same content have the same text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export const inputDigest = (input: unknown): string =>
  createHash('sha256').update(canonicalJson(input), 'utf8').digest('hex');

export type GraphRunFailureCode = GraphFailureCode | 'SCHEMA_INVALID';
export type GraphRunResult<T> =
  | { ok: true; output: T; requestId: string | null; cached: boolean }
  | { ok: false; code: GraphRunFailureCode; requestId: string | null };

/** The JSON a graph wrote, with or without a code fence around it. Undefined when it is not JSON. */
function readJson(text: string): unknown {
  const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text);
  try {
    return JSON.parse(fenced ? (fenced[1] as string) : text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Runs a graph once per input and case. A valid output on record for the case is returned with no request. An output that does not
 * pass `parse` is asked for once more; after the second failure the caller gets SCHEMA_INVALID and decides what
 * to do. A request that fails on the way (no credit, no network) is not repeated.
 */
export async function runGraph<T>(options: {
  client: GraphClient;
  store: GraphRunStore;
  graphId: string;
  input: unknown;
  /** Returns the checked output, or null when the value does not fit the schema. */
  parse: (value: unknown) => T | null;
  caseId: string | null;
  newId: () => string;
  now: () => string;
}): Promise<GraphRunResult<T>> {
  const { client, store, graphId, input, parse, caseId } = options;
  const digest = inputDigest(input);

  const kept = store.findValid(graphId, digest, caseId);
  if (kept) {
    const output = parse(kept.output);
    if (output !== null) return { ok: true, output, requestId: kept.requestId, cached: true };
  }

  let requestId: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const call = await client.call(graphId, input);
    requestId = call.requestId;
    const record = (valid: boolean, output: unknown): void =>
      store.record({
        id: options.newId(),
        graphId,
        inputDigest: digest,
        requestId: call.requestId,
        output,
        valid,
        latencyMs: call.latencyMs,
        at: options.now(),
        caseId,
      });
    if (!call.ok) {
      record(false, null);
      return { ok: false, code: call.code, requestId };
    }
    const value = readJson(call.text);
    const output = value === undefined ? null : parse(value);
    if (output !== null) {
      record(true, output);
      return { ok: true, output, requestId, cached: false };
    }
    record(false, null);
  }
  return { ok: false, code: 'SCHEMA_INVALID', requestId };
}
