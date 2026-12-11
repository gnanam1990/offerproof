// T-002: migrations apply to an empty file and are repeatable.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { CLAIM_TYPES, PERSON_CLAIM_TYPES } from '@offerproof/core';
import { migrate, openDatabase, type Database } from '../src/index.js';

let dir: string;
let db: Database;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'offerproof-db-'));
  db = openDatabase(path.join(dir, 'test.sqlite'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const schema = (d: Database) =>
  d.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();

test('an empty file gets every table of the design', () => {
  const applied = migrate(db);
  expect(applied.length).toBeGreaterThan(0);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => row.name);
  expect(tables).toEqual(
    [
      'cards',
      'cases',
      'claim_types',
      'claims',
      'consents',
      'evidence',
      'graph_runs',
      'ledger',
      'lookups',
      'plans',
      'referees',
      'schema_migrations',
    ].sort(),
  );
});

test('running the migrations a second time changes nothing', () => {
  migrate(db);
  const before = schema(db);
  const rows = db.prepare('SELECT * FROM schema_migrations ORDER BY name').all();
  expect(migrate(db)).toEqual([]);
  expect(schema(db)).toEqual(before);
  expect(db.prepare('SELECT * FROM schema_migrations ORDER BY name').all()).toEqual(rows);
});

test('a migration whose file changed after it was applied is refused', () => {
  migrate(db);
  db.prepare("UPDATE schema_migrations SET checksum = 'changed'").run();
  expect(() => migrate(db)).toThrow(/changed after it was applied/);
});

test('the file is opened with foreign keys on and write-ahead logging', () => {
  expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
  expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
});

test('the claim types in the database are the claim types in the code', () => {
  migrate(db);
  const rows = db.prepare('SELECT type, person_related FROM claim_types ORDER BY type').all();
  expect(rows.map((row) => row.type)).toEqual([...CLAIM_TYPES].sort());
  expect(rows.filter((row) => row.person_related === 1).map((row) => row.type)).toEqual([...PERSON_CLAIM_TYPES].sort());
});

test('a migration that fails part-way leaves nothing behind', () => {
  const bad = mkdtempSync(path.join(tmpdir(), 'offerproof-bad-migration-'));
  try {
    writeFileSync(
      path.join(bad, '0001_bad.sql'),
      'CREATE TABLE half_done (id TEXT); CREATE TABLE half_done (id TEXT);',
    );
    expect(() => migrate(db, { dir: bad })).toThrow();
    expect(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'half_done'").get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM schema_migrations').get()).toEqual({ n: 0 });
  } finally {
    rmSync(bad, { recursive: true, force: true });
  }
});
