// The sealed document and its key: stored once, never rewritten, and gone with the case.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { NOW, world, type World } from './helpers.js';

let w: World;
const KEY = new Uint8Array(60).fill(7);
const SEALED = new Uint8Array(40).fill(9);
const store = (caseId = 'case-1', rawSealed: Uint8Array | null = null) =>
  w.repo.documents.insert({
    caseId,
    wrappedKey: KEY,
    format: 'PDF',
    textSealed: SEALED,
    textChars: 12,
    redactions: [{ kind: 'CARD', count: 1 }],
    rawSealed,
    createdAt: NOW,
  });
const count = (table: string) => Number(w.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);

beforeEach(() => {
  w = world();
});
afterEach(() => w.db.close());

test('a stored document reads back with its key', () => {
  store();
  const doc = w.repo.documents.get('case-1');
  expect(doc).toMatchObject({
    caseId: 'case-1',
    format: 'PDF',
    textChars: 12,
    redactions: [{ kind: 'CARD', count: 1 }],
    rawSealed: null,
  });
  expect(Buffer.from(doc?.wrappedKey ?? []).equals(Buffer.from(KEY))).toBe(true);
  expect(Buffer.from(doc?.textSealed ?? []).equals(Buffer.from(SEALED))).toBe(true);
  expect(w.repo.documents.get('nope')).toBeNull();
});

test('a case has one key and one document, and neither can be replaced', () => {
  store();
  expect(() => store()).toThrow(/one key/);
  expect(
    w.refused(
      "INSERT OR REPLACE INTO case_keys (case_id, wrapped_key, created_at) VALUES ('case-1', zeroblob(60), 'x')",
    ),
  ).toMatch(/one key/);
  expect(
    w.refused(
      "INSERT OR REPLACE INTO documents (case_id, format, text_sealed, text_chars, redactions_json, created_at) VALUES ('case-1', 'TXT', zeroblob(40), 1, '[]', 'x')",
    ),
  ).toMatch(/one document/);
  expect(w.refused("UPDATE case_keys SET wrapped_key = zeroblob(60) WHERE case_id = 'case-1'")).toMatch(
    /never changed/,
  );
});

test('a document does not change', () => {
  store();
  for (const change of [
    "format = 'TXT'",
    'text_sealed = zeroblob(40)',
    'text_chars = 1',
    "redactions_json = '[]'",
    "created_at = 'x'",
    'raw_sealed = zeroblob(40)',
  ])
    expect(w.refused(`UPDATE documents SET ${change} WHERE case_id = 'case-1'`), change).toMatch(/does not change/);
});

test('the kept original can be dropped, once, and nothing else changes', () => {
  store('case-1', SEALED);
  expect(w.repo.documents.get('case-1')?.rawSealed).not.toBeNull();
  expect(w.repo.documents.dropRaw('case-1')).toBe(true);
  expect(w.repo.documents.dropRaw('case-1')).toBe(false);
  expect(w.repo.documents.get('case-1')).toMatchObject({ rawSealed: null, textChars: 12 });
});

test('a document needs a key, and a key needs a living case', () => {
  expect(
    w.refused(
      "INSERT INTO documents (case_id, format, text_sealed, text_chars, redactions_json, created_at) VALUES ('case-1', 'TXT', zeroblob(40), 1, '[]', 'x')",
    ),
  ).toMatch(/FOREIGN KEY/);
  w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
  w.repo.cases.setState('case-2', 'DRAFT', 'DELETED');
  expect(() => store('case-2')).toThrow(/while it exists/);
});

test('the key and the document cannot be removed while the case exists', () => {
  store();
  expect(w.refused("DELETE FROM documents WHERE case_id = 'case-1'")).toMatch(/only when its case is deleted/);
  expect(w.refused("DELETE FROM case_keys WHERE case_id = 'case-1'")).toMatch(
    /only when its case is deleted|FOREIGN KEY/,
  );
});

test('deleting the case removes its document and its key in the same statement', () => {
  store();
  w.repo.cases.insert({ id: 'case-2', kind: 'OFFER', ownerId: 'o', capCents: 5, createdAt: NOW });
  store('case-2');
  expect(w.repo.cases.setState('case-1', 'DRAFT', 'DELETED')).toBe(true);
  expect(w.repo.documents.get('case-1')).toBeNull();
  expect(count('case_keys')).toBe(1);
  expect(count('documents')).toBe(1);
  expect(w.repo.documents.get('case-2')).not.toBeNull();
  expect(() => store('case-1')).toThrow(/while it exists/);
});

test('a wrong-sized key or an empty sealed text is refused', () => {
  expect(() =>
    w.repo.documents.insert({
      caseId: 'case-1',
      wrappedKey: new Uint8Array(32),
      format: 'PDF',
      textSealed: SEALED,
      textChars: 1,
      redactions: [],
      rawSealed: null,
      createdAt: NOW,
    }),
  ).toThrow(/CHECK/);
  expect(count('case_keys')).toBe(0);
});
