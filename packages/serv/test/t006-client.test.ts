// T-006: the graph client sends the documented request, stores the request id, reads the key from a 0600 file
// and never logs it.
import { inspect } from 'node:util';
import { describe, expect, test } from 'vitest';
import { createGraphClient, readServKey, SERV_RESPONSES_URL } from '../src/index.js';
import { completed, GRAPH, KEY_TEXT, keyFile, transport } from './helpers.js';

describe('the key file', () => {
  test('is read when only its owner can read it', () => {
    expect(readServKey(keyFile()).reveal()).toBe(KEY_TEXT);
  });
  test.each([0o640, 0o604, 0o644, 0o660, 0o620, 0o602, 0o610, 0o601])('is refused at mode %o', (mode) => {
    const file = keyFile(KEY_TEXT, mode);
    expect(() => readServKey(file)).toThrow(/0600/);
  });
  test('is refused when missing, empty or not one token', () => {
    expect(() => readServKey('/nonexistent/serv.key')).toThrow(/cannot be read/);
    expect(() => readServKey(keyFile(''))).toThrow(/one key/);
    expect(() => readServKey(keyFile('two words\n'))).toThrow(/one key/);
    expect(() => readServKey(keyFile('line-one-0123456789\nline-two-0123456789\n'))).toThrow(/one key/);
  });
  test('errors name the file and never its contents', () => {
    const file = keyFile('bad key ' + KEY_TEXT);
    try {
      readServKey(file);
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toContain(file);
      expect(String(error)).not.toContain(KEY_TEXT);
    }
  });
  test('the key does not show when printed, inspected or serialized', () => {
    const key = readServKey(keyFile());
    for (const shown of [String(key), `${key}`, inspect(key), inspect({ key }, { depth: 5 }), JSON.stringify({ key })])
      expect(shown).not.toContain(KEY_TEXT);
    expect(Object.keys(key)).toEqual([]);
  });
});

describe('a graph call', () => {
  const client = (answers: Parameters<typeof transport>[0], options = {}) => {
    const t = transport(answers);
    return { ...t, client: createGraphClient({ key: readServKey(keyFile()), fetch: t.fetch, ...options }) };
  };

  test('sends the documented request', async () => {
    const { client: c, sent } = client([completed({ claims: [] })]);
    const input = { kind: 'OFFER', text: 'Dear Asha' };
    await c.call(GRAPH, input);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(SERV_RESPONSES_URL);
    expect(SERV_RESPONSES_URL).toBe('https://inference-api.openserv.ai/v1/responses');
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.redirect).toBe('error');
    const headers = new Headers(sent[0]?.init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${KEY_TEXT}`);
    expect(headers.get('content-type')).toBe('application/json');
    expect(sent[0]?.body).toEqual({ model: GRAPH, instructions: JSON.stringify(input) });
  });

  test('returns the text and the request id of the run', async () => {
    const { client: c } = client([completed({ claims: [] }, 'req-abc')]);
    const result = await c.call(GRAPH, {});
    expect(result).toMatchObject({ ok: true, requestId: 'req-abc', text: '{"claims":[]}' });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  test('reads output_text when the run gives it, and falls back to the response id', async () => {
    const response = new Response(
      JSON.stringify({ id: 'resp_9', status: 'completed', output: [], output_text: 'hi' }),
      {
        status: 200,
      },
    );
    const { client: c } = client([response]);
    expect(await c.call(GRAPH, {})).toMatchObject({ ok: true, requestId: 'resp_9', text: 'hi' });
  });

  test('refuses anything that is not a graph id, without a request', async () => {
    for (const id of ['gpt-4', 'gr_', 'gr_abc', 'gr_abcdef/../x', 'https://example.com', '']) {
      const { client: c, sent } = client([]);
      expect(await c.call(id, {})).toMatchObject({ ok: false, code: 'NOT_A_GRAPH' });
      expect(sent).toHaveLength(0);
    }
  });

  test.each([
    [401, 'AUTH_FAILED'],
    [403, 'AUTH_FAILED'],
    [402, 'CREDITS_EXHAUSTED'],
    [404, 'GRAPH_NOT_FOUND'],
    [409, 'GRAPH_NOT_READY'],
    [429, 'RATE_LIMITED'],
    [400, 'BAD_REQUEST'],
    [500, 'UPSTREAM_ERROR'],
    [502, 'UPSTREAM_ERROR'],
  ])('status %i is the failure %s, with the request id kept', async (status, code) => {
    const { client: c } = client([
      new Response('{"error":"x"}', { status, headers: { 'x-openserv-request-id': 'req-f' } }),
    ]);
    expect(await c.call(GRAPH, {})).toMatchObject({ ok: false, code, requestId: 'req-f' });
  });

  test('a run that did not complete, a body that is not the documented shape, and an empty answer are failures', async () => {
    const bodies = [
      JSON.stringify({ id: 'r', status: 'failed', output: [] }),
      'not json',
      JSON.stringify({ status: 'completed' }),
      JSON.stringify({ id: 'r', status: 'completed', output: [{ type: 'message', content: [] }] }),
    ];
    const codes = ['RUN_FAILED', 'RESPONSE_INVALID', 'RESPONSE_INVALID', 'RESPONSE_INVALID'];
    for (const [index, body] of bodies.entries()) {
      const { client: c } = client([new Response(body, { status: 200 })]);
      expect(await c.call(GRAPH, {})).toMatchObject({ ok: false, code: codes[index] });
    }
  });

  test('a network error and a timeout are failures that do not carry the key', async () => {
    const leaky = new Error(`connect failed; headers were authorization: Bearer ${KEY_TEXT}`);
    const { client: c } = client([leaky]);
    const failed = await c.call(GRAPH, {});
    expect(failed).toMatchObject({ ok: false, code: 'NETWORK_ERROR', requestId: null });
    expect(JSON.stringify(failed)).not.toContain(KEY_TEXT);
    expect(inspect(failed, { depth: 9 })).not.toContain(KEY_TEXT);

    const hanging = transport([]);
    const slow = createGraphClient({
      key: readServKey(keyFile()),
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    expect(hanging.sent).toHaveLength(0);
    expect(await slow.call(GRAPH, {})).toMatchObject({ ok: false, code: 'TIMEOUT' });
  });

  test('a body that stops arriving ends at the timeout, whatever the transport does with the signal', async () => {
    const stalled = new Response(
      new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new TextEncoder().encode('{"id":')) }),
      {
        status: 200,
      },
    );
    const slow = createGraphClient({ key: readServKey(keyFile()), timeoutMs: 30, fetch: async () => stalled });
    const started = performance.now();
    expect(await slow.call(GRAPH, {})).toMatchObject({ ok: false, code: 'TIMEOUT' });
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test('fields the client does not need cannot make a completed answer unreadable', async () => {
    const answers = [
      { id: 'x'.repeat(300), status: 'completed', output: null, output_text: 'ok' },
      { id: 12, status: 'completed', output_text: 'ok' },
      {
        status: 'completed',
        output_text: '',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }],
      },
      {
        status: 'completed',
        output: [
          ...Array.from({ length: 80 }, () => ({ type: 'reasoning' })),
          { type: 'message', content: [{ type: 'output_text', text: 'ok' }] },
        ],
      },
      {
        status: 'completed',
        output: [
          { type: 'message', content: 'plain' },
          null,
          7,
          { type: 'message', content: [null, { type: 'output_text', text: 'ok' }] },
        ],
      },
    ];
    for (const answer of answers) {
      const { client: c } = client([new Response(JSON.stringify(answer), { status: 200 })]);
      expect(await c.call(GRAPH, {}), JSON.stringify(answer).slice(0, 60)).toMatchObject({ ok: true, text: 'ok' });
    }
  });

  test('a transport that answers with something that is not a response, and an input that is not JSON, are failures', async () => {
    const odd = createGraphClient({
      key: readServKey(keyFile()),
      fetch: async () => ({ status: 200 }) as unknown as Response,
    });
    expect(await odd.call(GRAPH, {})).toMatchObject({ ok: false, code: 'NETWORK_ERROR' });
    const { client: c, sent } = client([completed({ claims: [] })]);
    expect(await c.call(GRAPH, { n: 10n })).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(sent).toHaveLength(0);
    await c.call(GRAPH, undefined);
    expect(sent[0]?.body).toEqual({ model: GRAPH, instructions: 'null' });
  });

  test('a server that sends the key back does not get it into the result', async () => {
    const { client: c } = client([
      completed(`your key is ${KEY_TEXT}`, 'req-1'),
      completed({ claims: [] }, `id-${KEY_TEXT}`),
    ]);
    const echoed = await c.call(GRAPH, {});
    expect(echoed).toMatchObject({ ok: false, code: 'RESPONSE_INVALID' });
    const inHeader = await c.call(GRAPH, {});
    expect(JSON.stringify([echoed, inHeader])).not.toContain(KEY_TEXT);

    const escaped = KEY_TEXT.replace('s', '\\u0073');
    const half = Math.floor(KEY_TEXT.length / 2);
    const bodies = [
      `{"id":"${escaped}","status":"failed"}`,
      `{"id":"${escaped}","status":"completed","output_text":"ok"}`,
      JSON.stringify({
        status: 'completed',
        output: [
          { type: 'message', content: [{ type: 'output_text', text: KEY_TEXT.slice(0, half) }] },
          { type: 'message', content: [{ type: 'output_text', text: KEY_TEXT.slice(half) }] },
        ],
      }),
    ];
    for (const body of bodies) {
      const { client: one } = client([new Response(body, { status: 200 })]);
      const result = await one.call(GRAPH, {});
      // An id that is the key is dropped; text that is the key fails the call.
      expect(result.requestId).toBeNull();
      expect(JSON.stringify(result)).not.toContain(KEY_TEXT);
    }
  });

  test('an answer larger than the limit is refused', async () => {
    const { client: c } = client([completed('x'.repeat(2_000_000))]);
    expect(await c.call(GRAPH, {})).toMatchObject({ ok: false, code: 'RESPONSE_INVALID' });
  });

  test('nothing is written to the console, and the client does not show the key', async () => {
    const seen: string[] = [];
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const originals = methods.map((m) => console[m]);
    for (const m of methods) console[m] = (...args: unknown[]) => void seen.push(args.map(String).join(' '));
    try {
      const { client: c } = client([completed({ claims: [] }), new Response('no', { status: 401 }), new Error('boom')]);
      await c.call(GRAPH, {});
      await c.call(GRAPH, {});
      await c.call(GRAPH, {});
      expect(inspect(c, { depth: 9, showHidden: true })).not.toContain(KEY_TEXT);
      expect(JSON.stringify(c)).not.toContain(KEY_TEXT);
    } finally {
      methods.forEach((m, index) => (console[m] = originals[index] as (typeof console)[typeof m]));
    }
    expect(seen).toEqual([]);
  });
});
