// T-002: migrations apply to an empty file and are repeatable.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** Runs `work` with a scratch migrations directory holding the given files. */
function withMigrations(files: Record<string, string>, work: (dir: string) => void): void {
  const scratch = mkdtempSync(path.join(tmpdir(), 'offerproof-migrations-'));
  try {
    for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(scratch, name), sql);
    work(scratch);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
const REAL_DIR = path.resolve(import.meta.dirname, '..', 'migrations');

test('a file edited after it was applied is refused', () => {
  withMigrations({ '0001_a.sql': 'CREATE TABLE a (id TEXT);' }, (scratch) => {
    migrate(db, { dir: scratch });
    writeFileSync(path.join(scratch, '0001_a.sql'), 'CREATE TABLE a (id TEXT, more TEXT);');
    expect(() => migrate(db, { dir: scratch })).toThrow(/changed after it was applied/);
  });
});

test('a checkout with Windows line endings is the same migration', () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'offerproof-crlf-'));
  try {
    migrate(db);
    cpSync(REAL_DIR, scratch, { recursive: true });
    for (const name of readdirSync(scratch)) {
      const file = path.join(scratch, name);
      writeFileSync(file, readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
    }
    expect(migrate(db, { dir: scratch })).toEqual([]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('a migration that ends the transaction itself is refused before it runs', () => {
  for (const sql of [
    'CREATE TABLE a (id TEXT); COMMIT; CREATE TABLE b (id TEXT);',
    'BEGIN; CREATE TABLE a (id TEXT);',
    'ROLLBACK;',
  ])
    withMigrations({ '0001_a.sql': sql }, (scratch) => {
      expect(() => migrate(db, { dir: scratch })).toThrow(/must not start or end a transaction/);
      expect(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('a', 'b')").get()).toEqual({ n: 0 });
    });
});

test('a trigger body is not mistaken for transaction control', () => {
  const sql =
    "CREATE TABLE a (id TEXT);\nCREATE TRIGGER t BEFORE DELETE ON a\nBEGIN\n  SELECT RAISE(ROLLBACK, 'no');\nEND;\n-- COMMIT; in a comment";
  withMigrations({ '0001_a.sql': sql }, (scratch) => expect(migrate(db, { dir: scratch })).toEqual(['0001_a.sql']));
});

test('badly named, duplicate, late and missing files are errors, not silence', () => {
  for (const name of ['0002-dash.sql', '0003_Upper.sql', '4_short.sql', '00005_long.sql', '0006_x.SQL'])
    withMigrations({ [name]: 'SELECT 1;' }, (scratch) =>
      expect(() => migrate(db, { dir: scratch })).toThrow(/not named like/),
    );
  withMigrations({ '0001_a.sql': 'SELECT 1;', '0001_b.sql': 'SELECT 1;' }, (scratch) =>
    expect(() => migrate(db, { dir: scratch })).toThrow(/share the number/),
  );
  withMigrations(
    { '0001_a.sql': 'CREATE TABLE a (id TEXT);', '0003_c.sql': 'CREATE TABLE c (id TEXT);' },
    (scratch) => {
      migrate(db, { dir: scratch });
      writeFileSync(path.join(scratch, '0002_b.sql'), 'CREATE TABLE b (id TEXT);');
      expect(() => migrate(db, { dir: scratch })).toThrow(/sorts before/);
      rmSync(path.join(scratch, '0002_b.sql'));
      rmSync(path.join(scratch, '0003_c.sql'));
      expect(() => migrate(db, { dir: scratch })).toThrow(/has no file/);
    },
  );
});

test('a second connection that starts at the same moment does not apply a migration twice', () => {
  const other = openDatabase(path.join(dir, 'test.sqlite'));
  try {
    migrate(db);
    expect(migrate(other)).toEqual([]);
  } finally {
    other.close();
  }
});
