import { createRepositories, migrate, openDatabase, type Database, type Repositories } from '../src/index.js';

export const NOW = '2026-12-11T10:00:00.000Z';

export interface World {
  db: Database;
  repo: Repositories;
  /** Moves a case from DRAFT to RUNNING through every state on the way. */
  run(caseId: string): void;
  /** Inserts a planned lookup. */
  plan(id: string, claimId: string): void;
  /** Inserts a ledger entry with plain SQL, as any caller could. */
  entry(
    kind: 'RESERVE' | 'CAPTURE' | 'RELEASE',
    id: string,
    lookupId: string,
    cents: number,
    key?: string,
    caseId?: string,
  ): void;
  /** Books the reserve of a planned lookup and moves it to RESERVED, in the order the database requires. */
  reserve(lookupId: string, cents?: number): void;
  /** Reserves, then moves the lookup to SENT: the money is now in flight. */
  send(lookupId: string, cents?: number): void;
  /** Runs SQL that must be refused, and returns the error message. */
  refused(sql: string): string;
}

/** One case (cap 50 cents) with a person claim `claim-repo` and a company claim `claim-co`. */
export function world(): World {
  const db = openDatabase(':memory:');
  migrate(db);
  const repo = createRepositories(db);
  repo.cases.insert({ id: 'case-1', kind: 'CANDIDATE', ownerId: 'owner-1', capCents: 50, createdAt: NOW });
  repo.claims.insert({
    id: 'claim-repo',
    caseId: 'case-1',
    type: 'CONTRIBUTED_TO_REPO',
    subject: { repo: 'a/b' },
    textSpan: 'Contributed to a/b',
  });
  repo.claims.insert({
    id: 'claim-co',
    caseId: 'case-1',
    type: 'COMPANY_EXISTS',
    subject: { name: 'Acme Ltd' },
    textSpan: 'Acme Ltd',
  });
  const self: World = {
    db,
    repo,
    send(lookupId, cents = 5) {
      self.reserve(lookupId, cents);
      repo.lookups.setState(lookupId, 'RESERVED', 'SENT');
    },
    reserve(lookupId, cents = 5) {
      self.entry('RESERVE', `reserve-${lookupId}`, lookupId, cents);
      repo.lookups.setState(lookupId, 'PLANNED', 'RESERVED');
    },
    run(caseId) {
      for (const [from, to] of [
        ['DRAFT', 'EXTRACTED'],
        ['EXTRACTED', 'PLANNED'],
        ['PLANNED', 'AWAITING_APPROVAL'],
        ['AWAITING_APPROVAL', 'RUNNING'],
      ] as const)
        repo.cases.setState(caseId, from, to);
    },
    plan(id, claimId) {
      repo.lookups.insert({ id, claimId, serviceId: 'svc', requestDigest: `digest-${id}`, createdAt: NOW });
    },
    entry(kind, id, lookupId, cents, key = `key-${lookupId}`, caseId = 'case-1') {
      db.prepare(
        'INSERT INTO ledger (id, case_id, lookup_id, kind, cents, idempotency_key, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(id, caseId, lookupId, kind, cents, key, NOW);
    },
    refused(sql) {
      try {
        db.exec(sql);
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
      throw new Error(`Expected the database to refuse: ${sql}`);
    },
  };
  return self;
}
