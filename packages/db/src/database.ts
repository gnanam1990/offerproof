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
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // The transaction may already be gone (a trigger raised ROLLBACK, or the work ended it). Report the real error.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

const MIGRATION_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
/** A statement that starts or ends a transaction; a trigger body's BEGIN and RAISE(ROLLBACK) do not match. */
const OWN_TRANSACTION = /(^|;)\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|END\s+TRANSACTION)\b/i;

/** Line endings must not change a migration's identity: a Windows checkout may rewrite them. */
const normalize = (sql: string): string => sql.replace(/\r\n?/g, '\n');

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
    if (OWN_TRANSACTION.test(sql.replace(/--[^\n]*/g, '')))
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
