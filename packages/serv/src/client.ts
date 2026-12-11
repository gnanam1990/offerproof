import { z } from 'zod';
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
 * The response body of a graph run, as far as this client reads it. Written from the builder's earlier project;
 * spike S3 replaces it with the shape of a real run of this project's graph.
 */
const ResponseBody = z.object({
  id: z.string().min(1).max(200).optional(),
  status: z.string().max(40),
  output: z
    .array(
      z.looseObject({
        type: z.string().max(40),
        content: z
          .array(z.looseObject({ type: z.string().max(40), text: z.string().optional() }))
          .max(16)
          .optional(),
      }),
    )
    .max(64)
    .optional(),
  output_text: z.string().nullable().optional(),
});

const STATUS_CODES: Record<number, GraphFailureCode> = {
  401: 'AUTH_FAILED',
  403: 'AUTH_FAILED',
  402: 'CREDITS_EXHAUSTED',
  404: 'GRAPH_NOT_FOUND',
  409: 'GRAPH_NOT_READY',
  429: 'RATE_LIMITED',
};

const requestIdOf = (value: string | null | undefined): string | null =>
  value !== null && value !== undefined && /^[\x21-\x7e]{1,200}$/.test(value) ? value : null;

/** Reads the body up to the limit. Null when it is larger. */
async function readBounded(response: Response, limit: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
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

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      let raw: string | null;
      try {
        response = await send(SERV_RESPONSES_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${key.reveal()}`,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          // The run input travels as one JSON string: whatever a document says, it is data inside that string.
          body: JSON.stringify({ model: graphId, instructions: JSON.stringify(input) }),
          redirect: 'error',
          signal: controller.signal,
        });
        raw = await readBounded(response, MAX_RESPONSE_BYTES);
      } catch {
        // The error is not kept: a transport may put the request, with its headers, in its message.
        return failed(controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR');
      } finally {
        clearTimeout(timer);
      }

      const headerId = requestIdOf(response.headers.get('x-openserv-request-id'));
      if (!response.ok)
        return failed(
          STATUS_CODES[response.status] ?? (response.status >= 500 ? 'UPSTREAM_ERROR' : 'BAD_REQUEST'),
          headerId,
        );
      if (raw === null) return failed('RESPONSE_INVALID', headerId);

      let body: z.output<typeof ResponseBody>;
      try {
        body = ResponseBody.parse(JSON.parse(raw));
      } catch {
        return failed('RESPONSE_INVALID', headerId);
      }
      const requestId = headerId ?? requestIdOf(body.id);
      if (body.status !== 'completed') return failed('RUN_FAILED', requestId);
      const text =
        body.output_text ??
        (body.output ?? [])
          .flatMap((item) => (item.type === 'message' ? (item.content ?? []) : []))
          .map((part) => (part.type === 'output_text' ? (part.text ?? '') : ''))
          .join('');
      if (text.length === 0) return failed('RESPONSE_INVALID', requestId);
      return { ok: true, requestId, text, latencyMs: latency() };
    },
  });
}
