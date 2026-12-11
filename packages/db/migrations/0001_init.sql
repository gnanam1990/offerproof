-- First schema. Rules that protect consent and money live here as constraints and triggers, so they hold for
-- every statement a connection can run, including INSERT OR REPLACE and UPDATE OR REPLACE. Tables have no rowid,
-- so the primary key is the only key a statement can name. Out of scope: a connection that turns foreign keys or
-- check constraints off, drops a trigger or edits the schema.

CREATE TABLE claim_types (
  type TEXT PRIMARY KEY,
  person_related INTEGER NOT NULL CHECK (person_related IN (0, 1))
) STRICT, WITHOUT ROWID;

INSERT INTO claim_types (type, person_related) VALUES
  ('COMPANY_EXISTS', 0),
  ('COMPANY_NUMBER_MATCHES_NAME', 0),
  ('COMPANY_ACTIVE', 0),
  ('COMPANY_ADDRESS_MATCHES', 0),
  ('SENDER_DOMAIN_BELONGS_TO_COMPANY', 0),
  ('SENDER_DOMAIN_AGE', 0),
  ('SENDER_EMAIL_DELIVERABLE', 0),
  ('COMPANY_NOT_SANCTIONED', 0),
  ('COMPANY_HAS_PUBLIC_PRESENCE', 0),
  ('RECRUITER_ACCOUNT_EXISTS', 0),
  ('OFFER_ASKS_FOR_PAYMENT', 0),
  ('EMPLOYER_EXISTED_IN_PERIOD', 1),
  ('CONTRIBUTED_TO_REPO', 1),
  ('CONTROLS_GITHUB_ACCOUNT', 1),
  ('REFEREE_CONFIRMS_PERIOD', 1);

-- The consent rule reads this table, so it is closed. A later migration that adds a type drops these three
-- triggers, changes the rows and creates them again.
CREATE TRIGGER claim_types_closed_insert BEFORE INSERT ON claim_types
BEGIN
  SELECT RAISE(ABORT, 'claim types change only by migration');
END;
CREATE TRIGGER claim_types_closed_update BEFORE UPDATE ON claim_types
BEGIN
  SELECT RAISE(ABORT, 'claim types change only by migration');
END;
CREATE TRIGGER claim_types_closed_delete BEFORE DELETE ON claim_types
BEGIN
  SELECT RAISE(ABORT, 'claim types change only by migration');
END;

-- ---------------------------------------------------------------------------------------------------------
-- Cases
-- ---------------------------------------------------------------------------------------------------------

CREATE TABLE cases (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('OFFER', 'CANDIDATE')),
  owner_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    state IN ('DRAFT', 'EXTRACTED', 'PLANNED', 'AWAITING_APPROVAL', 'RUNNING', 'DONE', 'FAILED', 'DELETED')
  ),
  cap_cents INTEGER NOT NULL CHECK (cap_cents BETWEEN 0 AND 100000000),
  spent_cents INTEGER NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (spent_cents <= cap_cents)
) STRICT, WITHOUT ROWID;
CREATE INDEX cases_owner ON cases (owner_id);

CREATE TRIGGER cases_insert_is_new BEFORE INSERT ON cases
WHEN EXISTS (SELECT 1 FROM cases WHERE id = NEW.id) OR NEW.state IS NOT 'DRAFT' OR NEW.spent_cents IS NOT 0
BEGIN
  SELECT RAISE(ABORT, 'a case is inserted once, as a draft with nothing spent');
END;

CREATE TRIGGER cases_keep_id BEFORE UPDATE OF id ON cases
WHEN NEW.id IS NOT OLD.id
BEGIN
  SELECT RAISE(ABORT, 'a case cannot change its id');
END;

-- In the three state-machine triggers the pair is wrapped in coalesce: UPDATE OR REPLACE ... SET state = NULL
-- would otherwise slip past (NULL NOT IN is not true) and SQLite would then write the column default.

-- Deleting a case is a state, not a missing row: the row stays so nothing can be inserted again under its id.
CREATE TRIGGER cases_are_kept BEFORE DELETE ON cases
BEGIN
  SELECT RAISE(ABORT, 'a case row is never deleted');
END;

CREATE TRIGGER cases_follow_the_state_machine BEFORE UPDATE OF state ON cases
WHEN NEW.state IS NOT OLD.state
  AND coalesce(OLD.state || '>' || NEW.state, '') NOT IN (
    'DRAFT>EXTRACTED', 'DRAFT>FAILED', 'DRAFT>DELETED',
    'EXTRACTED>PLANNED', 'EXTRACTED>DONE', 'EXTRACTED>FAILED', 'EXTRACTED>DELETED',
    'PLANNED>AWAITING_APPROVAL', 'PLANNED>FAILED', 'PLANNED>DELETED',
    'AWAITING_APPROVAL>RUNNING', 'AWAITING_APPROVAL>FAILED', 'AWAITING_APPROVAL>DELETED',
    'RUNNING>DONE', 'RUNNING>FAILED',
    'DONE>DELETED',
    'FAILED>DELETED'
  )
BEGIN
  SELECT RAISE(ABORT, 'the case state machine does not allow this change');
END;

-- The cap is what the owner approved. It cannot move once the case is running.
CREATE TRIGGER cases_cap_is_fixed_once_running BEFORE UPDATE OF cap_cents ON cases
WHEN NEW.cap_cents IS NOT OLD.cap_cents
  AND (
    OLD.state NOT IN ('DRAFT', 'EXTRACTED', 'PLANNED', 'AWAITING_APPROVAL')
    OR NEW.state NOT IN ('DRAFT', 'EXTRACTED', 'PLANNED', 'AWAITING_APPROVAL')
  )
BEGIN
  SELECT RAISE(ABORT, 'the cap cannot change after approval');
END;

-- ---------------------------------------------------------------------------------------------------------
-- Consents
-- ---------------------------------------------------------------------------------------------------------

CREATE TABLE consents (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  subject TEXT NOT NULL,
  scope_json TEXT NOT NULL CHECK (json_valid(scope_json) AND json_type(scope_json) = 'array'),
  text_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL CHECK (length(accepted_at) > 0),
  revoked_at TEXT CHECK (revoked_at IS NULL OR length(revoked_at) > 0)
) STRICT, WITHOUT ROWID;
CREATE INDEX consents_case ON consents (case_id);

CREATE TRIGGER consents_insert_is_new BEFORE INSERT ON consents
WHEN EXISTS (SELECT 1 FROM consents WHERE id = NEW.id) OR NEW.revoked_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'a consent is inserted once, and live');
END;

CREATE TRIGGER consents_scope_is_known_types BEFORE INSERT ON consents
WHEN json_array_length(NEW.scope_json) = 0
  OR EXISTS (
    SELECT 1 FROM json_each(NEW.scope_json) j
    WHERE j.type IS NOT 'text' OR j.value NOT IN (SELECT type FROM claim_types)
  )
BEGIN
  SELECT RAISE(ABORT, 'a consent scope is a non-empty list of known claim types');
END;

-- A consent is evidence of what was agreed. Only its revocation may change, and only once.
CREATE TRIGGER consents_are_fixed BEFORE UPDATE ON consents
WHEN NEW.id IS NOT OLD.id
  OR NEW.case_id IS NOT OLD.case_id
  OR NEW.subject IS NOT OLD.subject
  OR NEW.scope_json IS NOT OLD.scope_json
  OR NEW.text_version IS NOT OLD.text_version
  OR NEW.accepted_at IS NOT OLD.accepted_at
  OR OLD.revoked_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'a consent can only be revoked, once');
END;

CREATE TRIGGER consents_are_kept BEFORE DELETE ON consents
BEGIN
  SELECT RAISE(ABORT, 'a consent is never deleted');
END;

-- ---------------------------------------------------------------------------------------------------------
-- Claims
-- ---------------------------------------------------------------------------------------------------------

CREATE TABLE claims (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  type TEXT NOT NULL REFERENCES claim_types (type),
  subject_json TEXT NOT NULL CHECK (json_valid(subject_json) AND json_type(subject_json) = 'object'),
  text_span TEXT NOT NULL CHECK (length(text_span) BETWEEN 1 AND 200),
  state TEXT NOT NULL DEFAULT 'EXTRACTED' CHECK (
    state IN ('EXTRACTED', 'CHECKING', 'SUPPORTED', 'CONTRADICTED', 'UNVERIFIABLE', 'NOT_CHECKED', 'REMOVED')
  ),
  verdict TEXT CHECK (verdict IN ('SUPPORTED', 'CONTRADICTED', 'UNVERIFIABLE', 'NOT_CHECKED')),
  verdict_rule TEXT,
  verdict_at TEXT,
  CHECK (verdict IS NULL OR verdict = state)
) STRICT, WITHOUT ROWID;
CREATE INDEX claims_case ON claims (case_id);

CREATE TRIGGER claims_insert_is_new BEFORE INSERT ON claims
WHEN EXISTS (SELECT 1 FROM claims WHERE id = NEW.id) OR NEW.state IS NOT 'EXTRACTED' OR NEW.verdict IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'a claim is inserted once, as extracted and without a verdict');
END;

-- The consent rule reads a claim's type and case through its id. None of the three may change.
CREATE TRIGGER claims_keep_identity BEFORE UPDATE ON claims
WHEN NEW.id IS NOT OLD.id OR NEW.type IS NOT OLD.type OR NEW.case_id IS NOT OLD.case_id
BEGIN
  SELECT RAISE(ABORT, 'a claim cannot change its id, its type or its case');
END;

CREATE TRIGGER claims_are_kept BEFORE DELETE ON claims
BEGIN
  SELECT RAISE(ABORT, 'a claim row is never deleted');
END;

CREATE TRIGGER claims_follow_the_state_machine BEFORE UPDATE OF state ON claims
WHEN NEW.state IS NOT OLD.state
  AND coalesce(OLD.state || '>' || NEW.state, '') NOT IN (
    'EXTRACTED>CHECKING', 'EXTRACTED>NOT_CHECKED', 'EXTRACTED>REMOVED',
    'CHECKING>SUPPORTED', 'CHECKING>CONTRADICTED', 'CHECKING>UNVERIFIABLE', 'CHECKING>NOT_CHECKED'
  )
BEGIN
  SELECT RAISE(ABORT, 'the claim state machine does not allow this change');
END;

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  graph_request_id TEXT,
  proposed_json TEXT NOT NULL CHECK (json_valid(proposed_json)),
  approved_json TEXT NOT NULL CHECK (json_valid(approved_json)),
  est_cents INTEGER NOT NULL CHECK (est_cents >= 0)
) STRICT, WITHOUT ROWID;

-- ---------------------------------------------------------------------------------------------------------
-- Lookups
-- ---------------------------------------------------------------------------------------------------------

CREATE TABLE lookups (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims (id),
  service_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'PLANNED' CHECK (
    state IN ('PLANNED', 'RESERVED', 'SENT', 'OK', 'SOURCE_ERROR', 'UNKNOWN', 'SKIPPED')
  ),
  price_cents INTEGER CHECK (price_cents >= 0),
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
) STRICT, WITHOUT ROWID;
CREATE INDEX lookups_claim ON lookups (claim_id);

CREATE TRIGGER lookups_insert_is_new BEFORE INSERT ON lookups
WHEN EXISTS (SELECT 1 FROM lookups WHERE id = NEW.id) OR NEW.state IS NOT 'PLANNED'
BEGIN
  SELECT RAISE(ABORT, 'a lookup is inserted once, as planned');
END;

CREATE TRIGGER lookups_need_a_live_claim BEFORE INSERT ON lookups
WHEN EXISTS (
  SELECT 1 FROM claims c JOIN cases k ON k.id = c.case_id
  WHERE c.id = NEW.claim_id AND (c.state NOT IN ('EXTRACTED', 'CHECKING') OR k.state = 'DELETED')
)
BEGIN
  SELECT RAISE(ABORT, 'a lookup needs a claim that is still being checked');
END;

-- No lookup about a person without a live consent, for that case, that names the claim type.
CREATE TRIGGER lookups_require_consent BEFORE INSERT ON lookups
WHEN EXISTS (
    SELECT 1 FROM claims c JOIN claim_types t ON t.type = c.type
    WHERE c.id = NEW.claim_id AND t.person_related = 1
  )
  AND NOT EXISTS (
    SELECT 1
    FROM claims c
    JOIN consents s ON s.case_id = c.case_id AND s.revoked_at IS NULL
    JOIN json_each(s.scope_json) j ON j.value = c.type
    WHERE c.id = NEW.claim_id
  )
BEGIN
  SELECT RAISE(ABORT, 'no live consent covers this lookup');
END;

-- The same rule again at the two steps that lead to payment: a consent revoked after planning stops the lookup.
-- A lookup already sent may still settle (OK, SOURCE_ERROR, UNKNOWN): the money is in flight.
CREATE TRIGGER lookups_require_consent_to_pay BEFORE UPDATE OF state ON lookups
WHEN NEW.state IN ('RESERVED', 'SENT')
  AND NEW.state IS NOT OLD.state
  AND EXISTS (
    SELECT 1 FROM claims c JOIN claim_types t ON t.type = c.type
    WHERE c.id = NEW.claim_id AND t.person_related = 1
  )
  AND NOT EXISTS (
    SELECT 1
    FROM claims c
    JOIN consents s ON s.case_id = c.case_id AND s.revoked_at IS NULL
    JOIN json_each(s.scope_json) j ON j.value = c.type
    WHERE c.id = NEW.claim_id
  )
BEGIN
  SELECT RAISE(ABORT, 'no live consent covers this lookup');
END;

CREATE TRIGGER lookups_keep_identity BEFORE UPDATE ON lookups
WHEN NEW.id IS NOT OLD.id OR NEW.claim_id IS NOT OLD.claim_id
BEGIN
  SELECT RAISE(ABORT, 'a lookup cannot change its id or move to another claim');
END;

CREATE TRIGGER lookups_are_kept BEFORE DELETE ON lookups
BEGIN
  SELECT RAISE(ABORT, 'a lookup row is never deleted');
END;

-- SENT is entered once and has no way back, so a lookup is sent at most one time.
CREATE TRIGGER lookups_follow_the_state_machine BEFORE UPDATE OF state ON lookups
WHEN NEW.state IS NOT OLD.state
  AND coalesce(OLD.state || '>' || NEW.state, '') NOT IN (
    'PLANNED>RESERVED', 'PLANNED>SKIPPED',
    'RESERVED>SENT', 'RESERVED>SKIPPED',
    'SENT>OK', 'SENT>SOURCE_ERROR', 'SENT>UNKNOWN',
    'UNKNOWN>OK', 'UNKNOWN>SOURCE_ERROR'
  )
BEGIN
  SELECT RAISE(ABORT, 'the lookup state machine does not allow this change');
END;

-- ---------------------------------------------------------------------------------------------------------
-- Ledger: append-only record of money reserved, captured and released
-- ---------------------------------------------------------------------------------------------------------

CREATE TABLE ledger (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  lookup_id TEXT NOT NULL REFERENCES lookups (id),
  kind TEXT NOT NULL CHECK (kind IN ('RESERVE', 'CAPTURE', 'RELEASE')),
  cents INTEGER NOT NULL CHECK (cents BETWEEN 1 AND 100000000),
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) > 0),
  session_id TEXT,
  payment_source TEXT,
  receipt_digest TEXT,
  at TEXT NOT NULL
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX ledger_one_entry_of_each_kind_per_lookup ON ledger (lookup_id, kind);
CREATE UNIQUE INDEX ledger_key_once_per_kind ON ledger (idempotency_key, kind);
CREATE INDEX ledger_case ON ledger (case_id);

-- The unique indexes alone would let INSERT OR REPLACE evict an entry, so the same rules are checked before insert.
CREATE TRIGGER ledger_insert_is_new BEFORE INSERT ON ledger
WHEN EXISTS (SELECT 1 FROM ledger WHERE id = NEW.id)
  OR EXISTS (SELECT 1 FROM ledger WHERE lookup_id = NEW.lookup_id AND kind = NEW.kind)
BEGIN
  SELECT RAISE(ABORT, 'this ledger entry already exists');
END;

CREATE TRIGGER ledger_key_names_one_lookup BEFORE INSERT ON ledger
WHEN EXISTS (
  SELECT 1 FROM ledger WHERE idempotency_key = NEW.idempotency_key AND lookup_id IS NOT NEW.lookup_id
)
BEGIN
  SELECT RAISE(ABORT, 'an idempotency key belongs to one lookup');
END;

CREATE TRIGGER ledger_entry_is_for_its_case BEFORE INSERT ON ledger
WHEN NEW.case_id IS NOT (
  SELECT c.case_id FROM lookups l JOIN claims c ON c.id = l.claim_id WHERE l.id = NEW.lookup_id
)
BEGIN
  SELECT RAISE(ABORT, 'a ledger entry belongs to the case of its lookup');
END;

CREATE TRIGGER ledger_reserve_only_while_running BEFORE INSERT ON ledger
WHEN NEW.kind = 'RESERVE'
  AND (
    (SELECT state FROM cases WHERE id = NEW.case_id) IS NOT 'RUNNING'
    OR (SELECT state FROM lookups WHERE id = NEW.lookup_id) NOT IN ('PLANNED', 'RESERVED')
  )
BEGIN
  SELECT RAISE(ABORT, 'money is reserved only for a planned lookup of a running case');
END;

CREATE TRIGGER ledger_reserve_requires_consent BEFORE INSERT ON ledger
WHEN NEW.kind = 'RESERVE'
  AND EXISTS (
    SELECT 1 FROM lookups l JOIN claims c ON c.id = l.claim_id JOIN claim_types t ON t.type = c.type
    WHERE l.id = NEW.lookup_id AND t.person_related = 1
  )
  AND NOT EXISTS (
    SELECT 1
    FROM lookups l
    JOIN claims c ON c.id = l.claim_id
    JOIN consents s ON s.case_id = c.case_id AND s.revoked_at IS NULL
    JOIN json_each(s.scope_json) j ON j.value = c.type
    WHERE l.id = NEW.lookup_id
  )
BEGIN
  SELECT RAISE(ABORT, 'no live consent covers this lookup');
END;

-- Money committed for a case = reserved minus released. It never exceeds the cap.
CREATE TRIGGER ledger_reserve_within_cap BEFORE INSERT ON ledger
WHEN NEW.kind = 'RESERVE'
  AND NEW.cents + (
    SELECT coalesce(sum(CASE kind WHEN 'RESERVE' THEN cents WHEN 'RELEASE' THEN -cents ELSE 0 END), 0)
    FROM ledger WHERE case_id = NEW.case_id
  ) > (SELECT cap_cents FROM cases WHERE id = NEW.case_id)
BEGIN
  SELECT RAISE(ABORT, 'this reserve would pass the cap of the case');
END;

-- Money is captured only for a lookup that was sent, and released only for one that is not in flight. Without
-- the second rule a release during the call would free room under the cap while the money can still be taken.
CREATE TRIGGER ledger_capture_only_after_send BEFORE INSERT ON ledger
WHEN NEW.kind = 'CAPTURE'
  AND (SELECT state FROM lookups WHERE id = NEW.lookup_id) NOT IN ('SENT', 'OK', 'SOURCE_ERROR', 'UNKNOWN')
BEGIN
  SELECT RAISE(ABORT, 'money is captured only for a lookup that was sent');
END;

CREATE TRIGGER ledger_release_only_when_not_in_flight BEFORE INSERT ON ledger
WHEN NEW.kind = 'RELEASE'
  AND (SELECT state FROM lookups WHERE id = NEW.lookup_id) IN ('RESERVED', 'SENT', 'UNKNOWN')
BEGIN
  SELECT RAISE(ABORT, 'money is released only when the lookup is no longer on its way');
END;

-- A lookup that came back OK was paid for: its capture is booked before anything is released.
CREATE TRIGGER ledger_capture_before_release_when_ok BEFORE INSERT ON ledger
WHEN NEW.kind = 'RELEASE'
  AND (SELECT state FROM lookups WHERE id = NEW.lookup_id) = 'OK'
  AND NOT EXISTS (SELECT 1 FROM ledger WHERE lookup_id = NEW.lookup_id AND kind = 'CAPTURE')
BEGIN
  SELECT RAISE(ABORT, 'a paid lookup is captured before its reserve is released');
END;

-- There is one release per lookup, so it returns exactly what is left: a short release could never be completed.
CREATE TRIGGER ledger_release_returns_the_rest BEFORE INSERT ON ledger
WHEN NEW.kind = 'RELEASE'
  AND NEW.cents IS NOT (
    coalesce((SELECT cents FROM ledger WHERE lookup_id = NEW.lookup_id AND kind = 'RESERVE'), 0)
    - coalesce((SELECT sum(cents) FROM ledger WHERE lookup_id = NEW.lookup_id AND kind = 'CAPTURE'), 0)
  )
BEGIN
  SELECT RAISE(ABORT, 'a release returns exactly what is left of the reserve');
END;

-- A capture or a release settles a reserve of the same lookup, and together they never exceed it.
CREATE TRIGGER ledger_settles_a_reserve BEFORE INSERT ON ledger
WHEN NEW.kind IN ('CAPTURE', 'RELEASE')
  AND NEW.cents + (
    SELECT coalesce(sum(cents), 0) FROM ledger WHERE lookup_id = NEW.lookup_id AND kind IN ('CAPTURE', 'RELEASE')
  ) > coalesce((SELECT cents FROM ledger WHERE lookup_id = NEW.lookup_id AND kind = 'RESERVE'), 0)
BEGIN
  SELECT RAISE(ABORT, 'a capture or release needs a reserve of the same lookup that covers it');
END;

-- A lookup moves towards payment only inside a running case and only with its money already reserved.
CREATE TRIGGER lookups_pay_needs_a_reserve BEFORE UPDATE OF state ON lookups
WHEN NEW.state IN ('RESERVED', 'SENT')
  AND NEW.state IS NOT OLD.state
  AND (
    (SELECT k.state FROM claims c JOIN cases k ON k.id = c.case_id WHERE c.id = NEW.claim_id) IS NOT 'RUNNING'
    OR NOT EXISTS (SELECT 1 FROM ledger WHERE lookup_id = NEW.id AND kind = 'RESERVE')
    OR EXISTS (SELECT 1 FROM ledger WHERE lookup_id = NEW.id AND kind = 'RELEASE')
  )
BEGIN
  SELECT RAISE(ABORT, 'a lookup is reserved or sent only in a running case, with its reserve in the ledger');
END;

-- A case ends (DONE) or is deleted only when nothing of it can still cost money: no lookup on its way, and
-- every reserve fully captured or released. This also covers RUNNING → FAILED → DELETED.
CREATE TRIGGER cases_lookups_settle_first BEFORE UPDATE OF state ON cases
WHEN NEW.state IN ('DONE', 'DELETED')
  AND NEW.state IS NOT OLD.state
  AND EXISTS (
    SELECT 1 FROM lookups l JOIN claims c ON c.id = l.claim_id
    WHERE c.case_id = NEW.id AND l.state IN ('RESERVED', 'SENT', 'UNKNOWN')
  )
BEGIN
  SELECT RAISE(ABORT, 'lookups must settle before the case is done or deleted');
END;

CREATE TRIGGER cases_reserves_settle_first BEFORE UPDATE OF state ON cases
WHEN NEW.state IN ('DONE', 'DELETED')
  AND NEW.state IS NOT OLD.state
  AND EXISTS (
    SELECT 1 FROM ledger r
    WHERE r.case_id = NEW.id AND r.kind = 'RESERVE'
      AND r.cents > (
        SELECT coalesce(sum(s.cents), 0) FROM ledger s
        WHERE s.lookup_id = r.lookup_id AND s.kind IN ('CAPTURE', 'RELEASE')
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'reserves must settle before the case is done or deleted');
END;

CREATE TRIGGER ledger_is_append_only_update BEFORE UPDATE ON ledger
BEGIN
  SELECT RAISE(ABORT, 'ledger entries are never changed');
END;
CREATE TRIGGER ledger_is_append_only_delete BEFORE DELETE ON ledger
BEGIN
  SELECT RAISE(ABORT, 'ledger entries are never deleted');
END;

-- spent_cents is the sum of the captures of the case: kept by the first trigger, protected by the second.
CREATE TRIGGER ledger_capture_adds_to_spent AFTER INSERT ON ledger
WHEN NEW.kind = 'CAPTURE'
BEGIN
  UPDATE cases SET spent_cents = spent_cents + NEW.cents WHERE id = NEW.case_id;
END;

CREATE TRIGGER cases_spent_is_the_sum_of_captures BEFORE UPDATE OF spent_cents ON cases
WHEN NEW.spent_cents IS NOT (
  SELECT coalesce(sum(cents), 0) FROM ledger WHERE case_id = NEW.id AND kind = 'CAPTURE'
)
BEGIN
  SELECT RAISE(ABORT, 'spent_cents follows the ledger');
END;

-- ---------------------------------------------------------------------------------------------------------
-- Evidence, graph runs, cards, referees
-- ---------------------------------------------------------------------------------------------------------

CREATE TABLE evidence (
  id TEXT PRIMARY KEY,
  lookup_id TEXT NOT NULL REFERENCES lookups (id),
  source_name TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json) AND json_type(fields_json) = 'object'),
  raw_digest TEXT NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX evidence_lookup ON evidence (lookup_id);

CREATE TABLE graph_runs (
  id TEXT PRIMARY KEY,
  graph_id TEXT NOT NULL,
  input_digest TEXT NOT NULL,
  request_id TEXT,
  output_json TEXT CHECK (output_json IS NULL OR json_valid(output_json)),
  valid INTEGER NOT NULL CHECK (valid IN (0, 1)),
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  at TEXT NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX graph_runs_cache ON graph_runs (graph_id, input_digest);

CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  signature TEXT NOT NULL,
  key_id TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
) STRICT, WITHOUT ROWID;

CREATE TABLE referees (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  contact_enc TEXT NOT NULL,
  consent_id TEXT NOT NULL REFERENCES consents (id),
  state TEXT NOT NULL
) STRICT, WITHOUT ROWID;
