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
  | {
      ok: true;
      output: T;
      requestId: string | null;
      cached: boolean;
      /** False when the run could not be put on record (its case was deleted meanwhile, or the store failed). */
      stored: boolean;
    }
  | { ok: false; code: GraphRunFailureCode; requestId: string | null };

/**
 * The JSON a graph wrote. Models often wrap it: a code fence, a sentence before it, a line after it. So when the
 * whole text is not JSON, the stretch from the first brace to the last is tried. No pattern matching: the cost
 * is the cost of JSON.parse. Undefined when no JSON is found.
 */
export function readJson(text: string): unknown {
  const whole = text.replace(/^\uFEFF/, '').trim();
  const from = whole.indexOf('{');
  const to = whole.lastIndexOf('}');
  for (const candidate of [whole, from !== -1 && to > from ? whole.slice(from, to + 1) : null]) {
    if (candidate === null) continue;
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // try the next one
    }
  }
  return undefined;
}

/** Runs under way, by graph, input and case: a second caller waits for the first instead of paying again. */
const inFlight = new Map<string, Promise<GraphRunResult<unknown>>>();

/**
 * Runs a graph once per input and case. A valid output on record for the case is returned with no request. An output that does not
 * pass `parse` is asked for once more; after the second failure the caller gets SCHEMA_INVALID and decides what
 * to do. A request that fails on the way (no credit, no network) is not repeated.
 */
export interface RunGraphOptions<T> {
  client: GraphClient;
  store: GraphRunStore;
  graphId: string;
  input: unknown;
  /** Returns the checked output, or null when the value does not fit the schema. */
  parse: (value: unknown) => T | null;
  caseId: string | null;
  newId: () => string;
  now: () => string;
}

export async function runGraph<T>(options: RunGraphOptions<T>): Promise<GraphRunResult<T>> {
  let digest: string;
  try {
    digest = inputDigest(options.input);
  } catch {
    return { ok: false, code: 'BAD_REQUEST', requestId: null }; // an input that is not JSON data
  }
  const slot = `${options.graphId}\n${digest}\n${options.caseId ?? ''}\n${options.caseId === null ? 0 : 1}`;
  const running = inFlight.get(slot);
  if (running) {
    // The first caller's output is checked with this caller's own schema.
    const result = await running;
    if (!result.ok) return result;
    const output = options.parse(result.output);
    return output === null ? { ok: false, code: 'SCHEMA_INVALID', requestId: result.requestId } : { ...result, output };
  }
  const started = run(options, digest);
  inFlight.set(slot, started);
  try {
    return await started;
  } finally {
    inFlight.delete(slot);
  }
}

async function run<T>(options: RunGraphOptions<T>, digest: string): Promise<GraphRunResult<T>> {
  const { client, store, graphId, input, parse, caseId } = options;

  let kept: ReturnType<GraphRunStore['findValid']> = null;
  try {
    kept = store.findValid(graphId, digest, caseId);
  } catch {
    // A store that cannot be read is a cache miss.
  }
  if (kept) {
    const output = parse(kept.output);
    if (output !== null) return { ok: true, output, requestId: kept.requestId, cached: true, stored: true };
  }

  let requestId: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const call = await client.call(graphId, input);
    requestId = call.requestId;
    // A paid answer is returned even when it cannot be put on record.
    const record = (valid: boolean, output: unknown): boolean => {
      try {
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
        return true;
      } catch {
        return false;
      }
    };
    if (!call.ok) {
      record(false, null);
      return { ok: false, code: call.code, requestId };
    }
    const value = readJson(call.text);
    const output = value === undefined ? null : parse(value);
    if (output !== null) return { ok: true, output, requestId, cached: false, stored: record(true, output) };
    record(false, null);
  }
  return { ok: false, code: 'SCHEMA_INVALID', requestId };
}
