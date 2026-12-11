import type { ServKey } from './key.js';

export const SERV_RESPONSES_URL = 'https://inference-api.openserv.ai/v1/responses';
/** A graph id as the console shows it. A model name, a URL or a path is not a graph. */
export const GRAPH_ID_PATTERN = /^gr_[A-Za-z0-9]{6,64}$/;
/** The largest answer that is read. A claim list is a few kilobytes. */
export const MAX_RESPONSE_BYTES = 1_048_576;

export type GraphFailureCode =
  | 'NOT_A_GRAPH'
  | 'AUTH_FAILED'
  | 'CREDITS_EXHAUSTED'
  | 'GRAPH_NOT_FOUND'
  | 'GRAPH_NOT_READY'
  | 'RATE_LIMITED'
  | 'BAD_REQUEST'
  | 'UPSTREAM_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'RUN_FAILED'
  | 'RESPONSE_INVALID';

export type GraphCall =
  | { ok: true; requestId: string | null; text: string; latencyMs: number }
  | { ok: false; code: GraphFailureCode; requestId: string | null; latencyMs: number };

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface GraphClient {
  /** Runs the graph on the input. Never throws: every way it can go wrong is a failure code. */
  call(graphId: string, input: unknown): Promise<GraphCall>;
}

/**
 * Reads the text of a completed run from its body: `output_text`, or the `output_text` parts of the `message`
 * items of `output`. Only these fields are looked at, so a field this client does not need cannot make a paid
 * answer unreadable. Written from the builder's earlier project; spike S3 confirms it on a real run.
 */
function readBody(raw: string): { id: unknown; status: unknown; text: string } | null {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const { id, status, output, output_text: outputText } = body as Record<string, unknown>;
  if (typeof outputText === 'string' && outputText.length > 0) return { id, status, text: outputText };
  const texts: string[] = [];
  for (const item of Array.isArray(output) ? (output as unknown[]) : []) {
    if (item === null || typeof item !== 'object') continue;
    const { type, content } = item as Record<string, unknown>;
    if (type !== 'message' || !Array.isArray(content)) continue;
    for (const part of content as unknown[]) {
      if (part === null || typeof part !== 'object') continue;
      const { type: partType, text } = part as Record<string, unknown>;
      if (partType === 'output_text' && typeof text === 'string') texts.push(text);
    }
  }
  return { id, status, text: texts.join('') };
}

const STATUS_CODES: Record<number, GraphFailureCode> = {
  401: 'AUTH_FAILED',
  403: 'AUTH_FAILED',
  402: 'CREDITS_EXHAUSTED',
  404: 'GRAPH_NOT_FOUND',
  409: 'GRAPH_NOT_READY',
  429: 'RATE_LIMITED',
};

const requestIdOf = (value: unknown): string | null =>
  typeof value === 'string' && /^[\x21-\x7e]{1,200}$/.test(value) ? value : null;

/** Reads the body up to the limit; null when it is larger. Stops when the signal fires, whatever the transport does. */
async function readBounded(response: Response, limit: number, signal: AbortSignal): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const aborted = new Promise<never>((_resolve, reject) => {
    if (signal.aborted) reject(new Error('aborted'));
    else signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  aborted.catch(() => undefined);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error('not bytes');
      size += value.byteLength;
      if (size > limit) return null;
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createGraphClient(options: { key: ServKey; fetch?: FetchLike; timeoutMs?: number }): GraphClient {
  const { key } = options;
  const send: FetchLike = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const timeoutMs = options.timeoutMs ?? 60_000;

  return Object.freeze({
    async call(graphId: string, input: unknown): Promise<GraphCall> {
      const started = performance.now();
      const latency = (): number => Math.max(0, Math.round(performance.now() - started));
      const failed = (code: GraphFailureCode, requestId: string | null = null): GraphCall => ({
        ok: false,
        code,
        requestId,
        latencyMs: latency(),
      });
      if (!GRAPH_ID_PATTERN.test(graphId)) return failed('NOT_A_GRAPH');

      let body: string;
      try {
        // The run input travels as one JSON string: whatever a document says, it is data inside that string.
        body = JSON.stringify({ model: graphId, instructions: JSON.stringify(input ?? null) });
      } catch {
        return failed('BAD_REQUEST');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let status: number;
      let headerId: string | null;
      let raw: string | null;
      try {
        const response = await send(SERV_RESPONSES_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${key.reveal()}`,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body,
          redirect: 'error',
          signal: controller.signal,
        });
        status = response.status;
        headerId = requestIdOf(response.headers.get('x-openserv-request-id'));
        raw = await readBounded(response, MAX_RESPONSE_BYTES, controller.signal);
      } catch {
        // The error is not kept: a transport may put the request, with its headers, in its message.
        return failed(controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR');
      } finally {
        clearTimeout(timer);
      }

      // A server that sends the key back does not get it into a result or a record.
      const secret = key.reveal();
      if (headerId?.includes(secret)) headerId = null;
      if (raw?.includes(secret)) return failed('RESPONSE_INVALID', headerId);

      if (status < 200 || status > 299)
        return failed(STATUS_CODES[status] ?? (status >= 500 ? 'UPSTREAM_ERROR' : 'BAD_REQUEST'), headerId);
      const read = raw === null ? null : readBody(raw);
      if (read === null) return failed('RESPONSE_INVALID', headerId);
      // Again after parsing: an escaped or split echo of the key is whole only now.
      let requestId = headerId ?? requestIdOf(read.id);
      if (requestId?.includes(secret)) requestId = null;
      if (typeof read.status !== 'string') return failed('RESPONSE_INVALID', requestId);
      if (read.status !== 'completed') return failed('RUN_FAILED', requestId);
      if (read.text.length === 0) return failed('RESPONSE_INVALID', requestId);
      if (read.text.includes(secret)) return failed('RESPONSE_INVALID', requestId);
      return { ok: true, requestId, text: read.text, latencyMs: latency() };
    },
  });
}
