// POST /v1/cases: a pasted text or one uploaded file becomes a DRAFT case with a sealed, redacted document.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createRepositories, migrate, openDatabase, type Database, type Repositories } from '@offerproof/db';
import { open, openRaw, unwrapCaseKey } from '@offerproof/intake';
import { buildApp } from '../src/index.js';

const fixtures = path.resolve(import.meta.dirname, '../../../packages/intake/test/fixtures');
const fixture = (name: string) => readFileSync(path.join(fixtures, name));
const masterKey = randomBytes(32);
const OWNER = { 'x-test-owner': 'owner-1' };

let db: Database;
let repo: Repositories;
let app: FastifyInstance;
beforeEach(async () => {
  db = openDatabase(':memory:');
  migrate(db);
  repo = createRepositories(db);
  let n = 0;
  app = await buildApp({
    db,
    masterKey,
    authenticate: (request) => (request.headers['x-test-owner'] as string | undefined) ?? null,
    now: () => '2026-12-11T10:00:00.000Z',
    newId: () => `case-${(n += 1)}`,
  });
});
afterEach(async () => {
  await app.close();
  db.close();
});

function form(parts: Record<string, string>, file?: { name: string; bytes: Uint8Array; field?: string }) {
  const boundary = '----offerproof-test';
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(parts))
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  if (file)
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field ?? 'file'}"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      Buffer.from(file.bytes),
      Buffer.from('\r\n'),
    );
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    headers: { ...OWNER, 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}
const post = (options: { payload: unknown; headers?: Record<string, string> }) =>
  app.inject({ method: 'POST', url: '/v1/cases', headers: OWNER, ...options } as never);
const storedText = (caseId: string): string => {
  const doc = repo.documents.get(caseId);
  if (!doc) throw new Error('no document');
  return open(unwrapCaseKey(masterKey, caseId, doc.wrappedKey), caseId, 'text', doc.textSealed);
};
const rows = (table: string) => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);

describe('creating a case', () => {
  test('pasted text becomes a DRAFT case owned by the caller', async () => {
    const response = await post({
      payload: { kind: 'OFFER', text: 'Offer of  Employment\r\n\r\nNorthwind Logistics Ltd' },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      id: 'case-1',
      kind: 'OFFER',
      state: 'DRAFT',
      cap_cents: 50,
      created_at: '2026-12-11T10:00:00.000Z',
      document: { format: 'TEXT', chars: 43, redactions: [], original_kept: false },
    });
    expect(repo.cases.get('case-1')).toMatchObject({ ownerId: 'owner-1', state: 'DRAFT', capCents: 50, spentCents: 0 });
    expect(storedText('case-1')).toBe('Offer of Employment\nNorthwind Logistics Ltd');
  });

  test('an uploaded PDF, DOCX and TXT of the same letter store the same text', async () => {
    const texts: string[] = [];
    for (const name of ['offer.pdf', 'offer.docx', 'offer.txt']) {
      const response = await post(form({ kind: 'OFFER', cap_cents: '120' }, { name, bytes: fixture(name) }));
      expect(response.statusCode, name).toBe(201);
      expect(response.json().cap_cents).toBe(120);
      texts.push(storedText(response.json().id as string));
    }
    expect(texts[0]).toContain('Northwind Logistics Ltd, company number 09876543');
    expect(texts[1]).toBe(texts[0]);
    expect(texts[2]).toBe(texts[0]);
  });

  test('sensitive numbers are gone from what is stored and from the answer', async () => {
    const response = await post(form({ kind: 'OFFER' }, { name: 'offer.pdf', bytes: fixture('offer.pdf') }));
    expect(response.json().document.redactions).toEqual([
      { kind: 'BANK_ACCOUNT', count: 1 },
      { kind: 'CARD', count: 1 },
      { kind: 'NATIONAL_ID', count: 1 },
      { kind: 'SORT_CODE', count: 1 },
    ]);
    const text = storedText('case-1');
    for (const secret of ['31926819', '60-16-13', '4111', 'QQ 12 34 56 C']) {
      expect(text).not.toContain(secret);
      expect(response.body).not.toContain(secret);
    }
    expect(text).toContain('account number [REDACTED:BANK_ACCOUNT]');
  });

  test('the document is stored sealed: its words are not in the database as plain bytes', async () => {
    await post({ payload: { kind: 'OFFER', text: 'Northwind Logistics Ltd offers Priya Raman a role' } });
    const doc = repo.documents.get('case-1');
    expect(Buffer.from(doc?.textSealed ?? []).includes(Buffer.from('Northwind'))).toBe(false);
    expect(Buffer.from(doc?.wrappedKey ?? []).length).toBe(60);
    expect(() =>
      open(
        unwrapCaseKey(randomBytes(32), 'case-1', doc?.wrappedKey ?? new Uint8Array()),
        'case-1',
        'text',
        doc?.textSealed ?? new Uint8Array(),
      ),
    ).toThrow();
  });

  test('the original file is not kept unless asked for', async () => {
    await post(form({ kind: 'CANDIDATE' }, { name: 'offer.pdf', bytes: fixture('offer.pdf') }));
    expect(repo.documents.get('case-1')?.rawSealed).toBeNull();

    const kept = await post(
      form({ kind: 'CANDIDATE', keep_raw: 'true' }, { name: 'offer.pdf', bytes: fixture('offer.pdf') }),
    );
    expect(kept.json().document.original_kept).toBe(true);
    const doc = repo.documents.get('case-2');
    const raw = openRaw(
      unwrapCaseKey(masterKey, 'case-2', doc?.wrappedKey ?? new Uint8Array()),
      'case-2',
      'raw',
      doc?.rawSealed ?? new Uint8Array(),
    );
    expect(Buffer.from(raw).equals(fixture('offer.pdf'))).toBe(true);
  });

  test('deleting the case makes the document unreadable for good', async () => {
    await post({ payload: { kind: 'OFFER', text: 'Northwind Logistics Ltd' } });
    repo.cases.setState('case-1', 'DRAFT', 'DELETED');
    expect(repo.documents.get('case-1')).toBeNull();
    expect(rows('case_keys')).toBe(0);
  });
});

describe('requests that are refused', () => {
  const refused = async (response: Awaited<ReturnType<typeof post>>, status: number, code: string) => {
    expect(response.statusCode).toBe(status);
    expect(response.json().error.code).toBe(code);
    expect(rows('cases')).toBe(0);
    expect(rows('documents')).toBe(0);
    expect(rows('case_keys')).toBe(0);
  };

  test('no caller', async () => {
    const response = await app.inject({ method: 'POST', url: '/v1/cases', payload: { kind: 'OFFER', text: 'hello' } });
    await refused(response as never, 401, 'UNAUTHENTICATED');
  });

  test('a 20 MB file', async () => {
    const response = await post(form({ kind: 'OFFER' }, { name: 'big.pdf', bytes: new Uint8Array(20 * 1024 * 1024) }));
    await refused(response, 413, 'FILE_TOO_LARGE');
    expect(response.json().error.message).toBe('The file is larger than 10 MB.');
  });

  test('a file with a wrong extension, or content that does not match it', async () => {
    await refused(
      await post(form({ kind: 'OFFER' }, { name: 'offer.exe', bytes: fixture('offer.txt') })),
      415,
      'UNSUPPORTED_TYPE',
    );
    await refused(
      await post(form({ kind: 'OFFER' }, { name: 'offer.pdf', bytes: fixture('offer.txt') })),
      415,
      'TYPE_MISMATCH',
    );
  });

  test('an empty text, a missing kind, an unknown field, no file, two files', async () => {
    await refused(await post({ payload: { kind: 'OFFER', text: '   ' } }), 422, 'EMPTY');
    await refused(await post({ payload: { text: 'hello' } }), 400, 'BAD_REQUEST');
    await refused(await post({ payload: { kind: 'LOAN', text: 'hello' } }), 400, 'BAD_REQUEST');
    await refused(
      await post({ payload: { kind: 'OFFER', text: 'hello', owner_id: 'someone-else' } }),
      400,
      'BAD_REQUEST',
    );
    await refused(await post(form({ kind: 'OFFER' })), 400, 'BAD_REQUEST');
    await refused(
      await post(form({ kind: 'OFFER' }, { name: 'offer.txt', bytes: fixture('offer.txt'), field: 'document' })),
      400,
      'BAD_REQUEST',
    );
  });

  test('a cap above the limit, a negative cap, a cap that is not a whole number', async () => {
    await refused(await post({ payload: { kind: 'OFFER', text: 'hello', cap_cents: 301 } }), 422, 'CAP_TOO_HIGH');
    await refused(await post({ payload: { kind: 'OFFER', text: 'hello', cap_cents: -1 } }), 400, 'BAD_REQUEST');
    await refused(await post({ payload: { kind: 'OFFER', text: 'hello', cap_cents: 1.5 } }), 400, 'BAD_REQUEST');
    expect((await post({ payload: { kind: 'OFFER', text: 'hello', cap_cents: 0 } })).json().cap_cents).toBe(0);
  });

  test('a cap that is null, empty or not a plain number is an error, not a cap of zero', async () => {
    for (const cap of [null, '', '50', true, []])
      await refused(await post({ payload: { kind: 'OFFER', text: 'hello', cap_cents: cap } }), 400, 'BAD_REQUEST');
    for (const cap of ['', '0x10', '1e3', ' 5', '-1'])
      await refused(
        await post(form({ kind: 'OFFER', cap_cents: cap }, { name: 'offer.txt', bytes: fixture('offer.txt') })),
        400,
        'BAD_REQUEST',
      );
  });

  test('keep_raw with pasted text, and a field sent twice', async () => {
    await refused(await post({ payload: { kind: 'OFFER', text: 'hello', keep_raw: true } }), 400, 'BAD_REQUEST');
    const boundary = 'b';
    const field = (name: string, value: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const payload = `${field('kind', 'OFFER')}${field('kind', 'CANDIDATE')}--${boundary}--\r\n`;
    await refused(
      await post({ payload, headers: { ...OWNER, 'content-type': `multipart/form-data; boundary=${boundary}` } }),
      400,
      'BAD_REQUEST',
    );
  });

  test('a form field that is not plain text is refused, not ignored', async () => {
    const boundary = 'b';
    const payload =
      `--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nOFFER\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="cap_cents"\r\nContent-Type: application/json\r\n\r\n0\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="offer.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`;
    await refused(
      await post({ payload, headers: { ...OWNER, 'content-type': `multipart/form-data; boundary=${boundary}` } }),
      400,
      'BAD_REQUEST',
    );
  });

  test('a file part that has no file name', async () => {
    const boundary = 'b';
    const payload = `--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nOFFER\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"\r\nContent-Type: application/pdf\r\n\r\nhello\r\n--${boundary}--\r\n`;
    const response = await post({
      payload,
      headers: { ...OWNER, 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
    expect(response.statusCode).toBeLessThan(500);
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(rows('cases')).toBe(0);
  });

  test('an address that does not exist answers in the same shape', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/nothing/31926819', headers: OWNER });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'There is nothing at this address.' } });
  });

  test('a body that is neither JSON nor a form', async () => {
    const response = await post({ payload: 'kind=OFFER', headers: { ...OWNER, 'content-type': 'text/plain' } });
    await refused(response, 415, 'UNSUPPORTED_TYPE');
  });

  test('an answer to a bad request never quotes the document', async () => {
    const secretText = 'Priya Raman, account number 31926819';
    const bad = await post({ payload: { kind: 'LOAN', text: secretText } });
    const malformed = await post({
      payload: `{"kind":"OFFER","text":"${secretText}"`,
      headers: { ...OWNER, 'content-type': 'application/json' },
    });
    for (const response of [bad, malformed]) {
      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain('Priya');
      expect(response.body).not.toContain('31926819');
    }
  });

  test('a failure while storing leaves nothing behind and says nothing about why', async () => {
    db.exec('DROP TABLE documents');
    const response = await post({ payload: { kind: 'OFFER', text: 'Priya Raman' } });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } });
    expect(rows('cases')).toBe(0);
    expect(rows('case_keys')).toBe(0);
  });
});
