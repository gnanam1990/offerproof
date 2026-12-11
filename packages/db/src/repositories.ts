import {
  CASE_EVENTS,
  CLAIM_EVENTS,
  LOOKUP_EVENTS,
  isClaimType,
  nextCaseState,
  nextClaimState,
  nextLookupState,
  reachable,
  type Case,
  type CaseKind,
  type CaseState,
  type Claim,
  type ClaimState,
  type ClaimType,
  type Consent,
  type Lookup,
  type LookupState,
  type Verdict,
} from '@offerproof/core';
import type { Database } from './database.js';

export interface StoredDocument {
  caseId: string;
  format: 'TEXT' | 'TXT' | 'PDF' | 'DOCX';
  wrappedKey: Uint8Array;
  textSealed: Uint8Array;
  textChars: number;
  redactions: { kind: string; count: number }[];
  rawSealed: Uint8Array | null;
  createdAt: string;
}

type Row = Record<string, unknown>;
const text = (value: unknown): string => String(value);
const textOrNull = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));
const numberOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

function toCase(row: Row): Case {
  return {
    id: text(row.id),
    kind: text(row.kind) as CaseKind,
    ownerId: text(row.owner_id),
    state: text(row.state) as CaseState,
    capCents: Number(row.cap_cents),
    spentCents: Number(row.spent_cents),
    createdAt: text(row.created_at),
    deletedAt: textOrNull(row.deleted_at),
  };
}

function toClaim(row: Row): Claim {
  return {
    id: text(row.id),
    caseId: text(row.case_id),
    type: text(row.type) as ClaimType,
    subject: JSON.parse(text(row.subject_json)) as Record<string, string>,
    textSpan: text(row.text_span),
    state: text(row.state) as ClaimState,
    verdict: textOrNull(row.verdict) as Verdict | null,
    verdictRule: textOrNull(row.verdict_rule),
    verdictAt: textOrNull(row.verdict_at),
  };
}

function toConsent(row: Row): Consent {
  return {
    id: text(row.id),
    caseId: text(row.case_id),
    subject: text(row.subject),
    scope: JSON.parse(text(row.scope_json)) as ClaimType[],
    textVersion: text(row.text_version),
    acceptedAt: text(row.accepted_at),
    revokedAt: textOrNull(row.revoked_at),
  };
}

function toLookup(row: Row): Lookup {
  return {
    id: text(row.id),
    claimId: text(row.claim_id),
    serviceId: text(row.service_id),
    requestDigest: text(row.request_digest),
    state: text(row.state) as LookupState,
    priceCents: numberOrNull(row.price_cents),
    createdAt: text(row.created_at),
    startedAt: textOrNull(row.started_at),
    finishedAt: textOrNull(row.finished_at),
  };
}

/** Refuses a state change that no single event of the machine allows. Which event applies is the caller's business. */
function assertReachable(what: string, ok: boolean, from: string, to: string): void {
  if (!ok) throw new Error(`Illegal ${what} transition ${from} → ${to}`);
}

/**
 * Plain reads and writes. No business decisions are made here; the only rule applied is that a state change must be
 * one the state machine allows, and it is written compare-and-set so two writers cannot both win.
 */
export function createRepositories(db: Database) {
  const setState = (table: 'cases' | 'claims' | 'lookups', id: string, from: string, to: string): boolean =>
    db.prepare(`UPDATE ${table} SET state = ? WHERE id = ? AND state = ?`).run(to, id, from).changes === 1;

  return {
    cases: {
      insert(input: { id: string; kind: CaseKind; ownerId: string; capCents: number; createdAt: string }): void {
        if (!Number.isSafeInteger(input.capCents)) throw new Error('A cap is a whole number of cents');
        db.prepare('INSERT INTO cases (id, kind, owner_id, cap_cents, created_at) VALUES (?, ?, ?, ?, ?)').run(
          input.id,
          input.kind,
          input.ownerId,
          input.capCents,
          input.createdAt,
        );
      },
      get(id: string): Case | null {
        const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
        return row ? toCase(row) : null;
      },
      /** True when this call moved the case; false when it was no longer in `from`. */
      setState(id: string, from: CaseState, to: CaseState): boolean {
        assertReachable('case', reachable(nextCaseState, CASE_EVENTS, from, to), from, to);
        return setState('cases', id, from, to);
      },
    },
    consents: {
      insert(input: {
        id: string;
        caseId: string;
        subject: string;
        scope: readonly ClaimType[];
        textVersion: string;
        acceptedAt: string;
      }): void {
        if (input.scope.length === 0 || !input.scope.every((type) => isClaimType(type)))
          throw new Error('A consent scope must be a non-empty list of known claim types');
        db.prepare(
          'INSERT INTO consents (id, case_id, subject, scope_json, text_version, accepted_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(input.id, input.caseId, input.subject, JSON.stringify(input.scope), input.textVersion, input.acceptedAt);
      },
      get(id: string): Consent | null {
        const row = db.prepare('SELECT * FROM consents WHERE id = ?').get(id);
        return row ? toConsent(row) : null;
      },
      /** True when this call revoked it; false when it was already revoked or does not exist. */
      revoke(id: string, at: string): boolean {
        if (at.length === 0) throw new Error('A revocation needs its time');
        return (
          db.prepare('UPDATE consents SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(at, id).changes === 1
        );
      },
    },
    claims: {
      insert(input: {
        id: string;
        caseId: string;
        type: ClaimType;
        subject: Readonly<Record<string, string>>;
        textSpan: string;
      }): void {
        db.prepare('INSERT INTO claims (id, case_id, type, subject_json, text_span) VALUES (?, ?, ?, ?, ?)').run(
          input.id,
          input.caseId,
          input.type,
          JSON.stringify(input.subject),
          input.textSpan,
        );
      },
      listByCase(caseId: string): Claim[] {
        return db.prepare('SELECT * FROM claims WHERE case_id = ? ORDER BY id').all(caseId).map(toClaim);
      },
      setState(id: string, from: ClaimState, to: ClaimState): boolean {
        assertReachable('claim', reachable(nextClaimState, CLAIM_EVENTS, from, to), from, to);
        return setState('claims', id, from, to);
      },
    },
    documents: {
      /** Stores the wrapped case key and the sealed document together. Call inside the transaction that inserts the case. */
      insert(input: {
        caseId: string;
        wrappedKey: Uint8Array;
        format: 'TEXT' | 'TXT' | 'PDF' | 'DOCX';
        textSealed: Uint8Array;
        textChars: number;
        redactions: readonly { kind: string; count: number }[];
        rawSealed: Uint8Array | null;
        createdAt: string;
      }): void {
        db.prepare('INSERT INTO case_keys (case_id, wrapped_key, created_at) VALUES (?, ?, ?)').run(
          input.caseId,
          input.wrappedKey,
          input.createdAt,
        );
        db.prepare(
          'INSERT INTO documents (case_id, format, text_sealed, text_chars, redactions_json, raw_sealed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(
          input.caseId,
          input.format,
          input.textSealed,
          input.textChars,
          JSON.stringify(input.redactions),
          input.rawSealed,
          input.createdAt,
        );
      },
      /** The sealed document and the wrapped key that opens it, or null when there is none (or the case was deleted). */
      get(caseId: string): StoredDocument | null {
        const row = db
          .prepare(
            'SELECT d.*, k.wrapped_key FROM documents d JOIN case_keys k ON k.case_id = d.case_id WHERE d.case_id = ?',
          )
          .get(caseId);
        if (!row) return null;
        return {
          caseId: text(row.case_id),
          format: text(row.format) as StoredDocument['format'],
          wrappedKey: row.wrapped_key as Uint8Array,
          textSealed: row.text_sealed as Uint8Array,
          textChars: Number(row.text_chars),
          redactions: JSON.parse(text(row.redactions_json)) as StoredDocument['redactions'],
          rawSealed: (row.raw_sealed as Uint8Array | null) ?? null,
          createdAt: text(row.created_at),
        };
      },
      /** Drops the kept original. True when there was one. */
      dropRaw(caseId: string): boolean {
        return (
          db.prepare('UPDATE documents SET raw_sealed = NULL WHERE case_id = ? AND raw_sealed IS NOT NULL').run(caseId)
            .changes === 1
        );
      },
    },
    graphRuns: {
      /**
       * The newest valid run of this case for this graph and input, or null. A run made for another case is never
       * returned, so one owner cannot learn that someone else sent the same document.
       */
      findValid(
        graphId: string,
        inputDigest: string,
        caseId: string | null,
      ): { requestId: string | null; output: unknown } | null {
        const row = db
          .prepare(
            'SELECT request_id, output_json FROM graph_runs WHERE graph_id = ? AND input_digest = ? AND case_id IS ? AND valid = 1 ORDER BY at DESC, id DESC LIMIT 1',
          )
          .get(graphId, inputDigest, caseId);
        if (!row) return null;
        return { requestId: textOrNull(row.request_id), output: JSON.parse(String(row.output_json)) as unknown };
      },
      record(input: {
        id: string;
        graphId: string;
        inputDigest: string;
        requestId: string | null;
        output: unknown;
        valid: boolean;
        latencyMs: number;
        at: string;
        caseId: string | null;
      }): void {
        db.prepare(
          'INSERT INTO graph_runs (id, graph_id, input_digest, request_id, output_json, valid, latency_ms, at, case_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(
          input.id,
          input.graphId,
          input.inputDigest,
          input.requestId,
          input.output === null || input.output === undefined ? null : JSON.stringify(input.output),
          input.valid ? 1 : 0,
          Math.round(input.latencyMs),
          input.at,
          input.caseId,
        );
      },
    },
    lookups: {
      /** The database refuses this insert when the claim is about a person and no live consent covers it. */
      insert(input: {
        id: string;
        claimId: string;
        serviceId: string;
        requestDigest: string;
        createdAt: string;
      }): void {
        db.prepare(
          'INSERT INTO lookups (id, claim_id, service_id, request_digest, created_at) VALUES (?, ?, ?, ?, ?)',
        ).run(input.id, input.claimId, input.serviceId, input.requestDigest, input.createdAt);
      },
      get(id: string): Lookup | null {
        const row = db.prepare('SELECT * FROM lookups WHERE id = ?').get(id);
        return row ? toLookup(row) : null;
      },
      setState(id: string, from: LookupState, to: LookupState): boolean {
        assertReachable('lookup', reachable(nextLookupState, LOOKUP_EVENTS, from, to), from, to);
        return setState('lookups', id, from, to);
      },
    },
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
