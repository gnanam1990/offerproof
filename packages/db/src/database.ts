import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '..', 'migrations');

/** Opens (or creates) the database file with foreign keys enforced and write-ahead logging. */
export function openDatabase(file: string): Database {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  // An in-memory database has no log file; it reports "memory" and that is fine.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

/** Runs `work` in one write transaction; any error rolls everything back. */
export function inTransaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    if (result instanceof Promise) throw new Error('A transaction cannot wait: the work must be synchronous');
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // The transaction may already be gone (a trigger raised ROLLBACK, or the work ended it). Report the real error.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

const MIGRATION_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
const TRANSACTION_WORDS = new Set(['BEGIN', 'COMMIT', 'END', 'ROLLBACK', 'SAVEPOINT', 'RELEASE']);

/**
 * True when a top-level statement of the script starts or ends a transaction. Reads the SQL token by token, so
 * string literals, quoted names and comments are skipped, and the BEGIN … END of a trigger body (with any
 * CASE … END inside it) is not mistaken for transaction control. SAVEPOINT and RELEASE are refused too: a
 * migration has no reason to manage transactions at all. Errs on the safe side in one known case: an unquoted
 * column named `end` inside a trigger body reads as the end of the body; quote the name.
 */
export function controlsTransaction(sql: string): boolean {
  let first: string | null = null; // first word of the current top-level statement
  let sawTrigger = false;
  let position = 0; // which word of the statement we are at
  let previous = '';
  let inTriggerBody = false;
  let caseDepth = 0;
  let i = 0;
  const skipTo = (end: string, from: number): number => {
    const at = sql.indexOf(end, from);
    return at === -1 ? sql.length : at + end.length;
  };
  while (i < sql.length) {
    const ch = sql[i] as string;
    if (ch === '-' && sql[i + 1] === '-') i = skipTo('\n', i);
    else if (ch === '/' && sql[i + 1] === '*') i = skipTo('*/', i + 2);
    else if (ch === "'" || ch === '"' || ch === '`') {
      // A doubled quote inside the literal is an escaped quote, and reads as two literals back to back.
      i = skipTo(ch, i + 1);
    } else if (ch === '[') i = skipTo(']', i + 1);
    else if (ch === ';') {
      if (!inTriggerBody) {
        first = null;
        sawTrigger = false;
      }
      i += 1;
    } else if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < sql.length && /[A-Za-z0-9_]/.test(sql[end] as string)) end += 1;
      const word = sql.slice(i, end).toUpperCase();
      i = end;
      if (inTriggerBody) {
        if (word === 'CASE') caseDepth += 1;
        else if (word === 'END') {
          if (caseDepth > 0) caseDepth -= 1;
          else inTriggerBody = false;
        }
      } else if (first === null) {
        if (TRANSACTION_WORDS.has(word)) return true;
        first = word;
        position = 1;
      } else {
        position += 1;
        // CREATE [TEMP|TEMPORARY] TRIGGER only: `trigger` and `begin` are also legal column names elsewhere.
        const afterCreate = position === 2 || (position === 3 && (previous === 'TEMP' || previous === 'TEMPORARY'));
        if (first === 'CREATE' && word === 'TRIGGER' && afterCreate) sawTrigger = true;
        else if (sawTrigger && word === 'BEGIN') inTriggerBody = true;
        previous = word;
      }
    } else i += 1;
  }
  return false;
}

/** Line endings and a byte-order mark must not change a migration's identity: an editor or a checkout may add them. */
const normalize = (sql: string): string => sql.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

function readMigrations(dir: string): { name: string; sql: string; checksum: string }[] {
  const names = readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith('.sql'))
    .sort();
  const numbers = new Set<string>();
  return names.map((name) => {
    const match = MIGRATION_NAME.exec(name);
    if (!match) throw new Error(`Migration file ${name} is not named like 0001_what_it_does.sql`);
    const number = match[1] as string;
    if (numbers.has(number)) throw new Error(`Two migration files share the number ${number}`);
    numbers.add(number);
    const sql = normalize(readFileSync(path.join(dir, name), 'utf8'));
    if (controlsTransaction(sql))
      throw new Error(`Migration ${name} must not start or end a transaction: the runner does that`);
    return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  });
}

/**
 * Applies every migration file that has not been applied yet, in name order, each in its own transaction.
 * Returns the names applied by this call. Migrations are history, and a fix is a new file, so each of these is an
 * error: a file that changed after it was applied, an applied migration whose file is gone, and a new file that
 * sorts before one already applied.
 */
export function migrate(db: Database, options: { now?: () => string; dir?: string } = {}): string[] {
  const now = options.now ?? (() => new Date().toISOString());
  const files = readMigrations(options.dir ?? MIGRATIONS_DIR);
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT',
  );
  const readApplied = () =>
    new Map(
      db
        .prepare('SELECT name, checksum FROM schema_migrations ORDER BY name')
        .all()
        .map((row) => [String(row.name), String(row.checksum)]),
    );
  const applied = readApplied();
  const lastApplied = [...applied.keys()].at(-1);
  for (const name of applied.keys())
    if (!files.some((file) => file.name === name)) throw new Error(`Applied migration ${name} has no file`);

  const done: string[] = [];
  for (const { name, sql, checksum } of files) {
    const known = applied.get(name);
    if (known !== undefined) {
      if (known !== checksum) throw new Error(`Migration ${name} changed after it was applied`);
      continue;
    }
    if (lastApplied !== undefined && name < lastApplied)
      throw new Error(`Migration ${name} sorts before ${lastApplied}, which is already applied`);
    const ran = inTransaction(db, () => {
      // Another process may have applied it between the read above and this write lock.
      if (readApplied().has(name)) return false;
      db.exec(sql);
      if (!db.isTransaction) throw new Error(`Migration ${name} ended the runner's transaction`);
      db.prepare('INSERT INTO schema_migrations (name, checksum, applied_at) VALUES (?, ?, ?)').run(
        name,
        checksum,
        now(),
      );
      return true;
    });
    if (ran) done.push(name);
  }
  return done;
}
