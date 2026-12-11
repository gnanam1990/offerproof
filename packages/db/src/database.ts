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
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Applies every migration file that has not been applied yet, in name order, each in its own transaction.
 * Returns the names applied by this call. A file that changed after it was applied is an error: migrations are
 * history, a fix is a new file.
 */
export function migrate(db: Database, options: { now?: () => string; dir?: string } = {}): string[] {
  const now = options.now ?? (() => new Date().toISOString());
  const dir = options.dir ?? MIGRATIONS_DIR;
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT',
  );
  const applied = new Map(
    db
      .prepare('SELECT name, checksum FROM schema_migrations')
      .all()
      .map((row) => [String(row.name), String(row.checksum)]),
  );
  const files = readdirSync(dir)
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  const done: string[] = [];
  for (const name of files) {
    const sql = readFileSync(path.join(dir, name), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const known = applied.get(name);
    if (known !== undefined) {
      if (known !== checksum) throw new Error(`Migration ${name} changed after it was applied`);
      continue;
    }
    inTransaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name, checksum, applied_at) VALUES (?, ?, ?)').run(
        name,
        checksum,
        now(),
      );
    });
    done.push(name);
  }
  return done;
}
