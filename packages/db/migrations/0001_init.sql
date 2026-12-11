-- First schema. Rules that protect consent and money live here as constraints and triggers, so they hold
-- whatever the calling code does.

CREATE TABLE claim_types (
  type TEXT PRIMARY KEY,
  person_related INTEGER NOT NULL CHECK (person_related IN (0, 1))
) STRICT;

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

CREATE TABLE cases (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('OFFER', 'CANDIDATE')),
  owner_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    state IN ('DRAFT', 'EXTRACTED', 'PLANNED', 'AWAITING_APPROVAL', 'RUNNING', 'DONE', 'FAILED', 'DELETED')
  ),
  cap_cents INTEGER NOT NULL CHECK (cap_cents >= 0),
  spent_cents INTEGER NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (spent_cents <= cap_cents)
) STRICT;
CREATE INDEX cases_owner ON cases (owner_id);

CREATE TABLE consents (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  subject TEXT NOT NULL,
  scope_json TEXT NOT NULL CHECK (json_valid(scope_json) AND json_type(scope_json) = 'array'),
  text_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  revoked_at TEXT
) STRICT;
CREATE INDEX consents_case ON consents (case_id);

-- A consent is evidence of what was agreed. Only its revocation may change, and only once.
CREATE TRIGGER consents_are_fixed
BEFORE UPDATE ON consents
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
  verdict_at TEXT
) STRICT;
CREATE INDEX claims_case ON claims (case_id);

-- The consent check below reads a claim's type and case. Neither may change after the claim exists.
CREATE TRIGGER claims_keep_type_and_case
BEFORE UPDATE OF type, case_id ON claims
WHEN NEW.type IS NOT OLD.type OR NEW.case_id IS NOT OLD.case_id
BEGIN
  SELECT RAISE(ABORT, 'a claim cannot change its type or its case');
END;

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  graph_request_id TEXT,
  proposed_json TEXT NOT NULL CHECK (json_valid(proposed_json)),
  approved_json TEXT NOT NULL CHECK (json_valid(approved_json)),
  est_cents INTEGER NOT NULL CHECK (est_cents >= 0)
) STRICT;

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
) STRICT;
CREATE INDEX lookups_claim ON lookups (claim_id);

-- No lookup about a person without a live consent, for that case, that names the claim type.
CREATE TRIGGER lookups_require_consent
BEFORE INSERT ON lookups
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
CREATE TRIGGER lookups_require_consent_to_pay
BEFORE UPDATE OF state ON lookups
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

CREATE TRIGGER lookups_keep_claim
BEFORE UPDATE OF claim_id ON lookups
WHEN NEW.claim_id IS NOT OLD.claim_id
BEGIN
  SELECT RAISE(ABORT, 'a lookup cannot move to another claim');
END;

CREATE TABLE ledger (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  lookup_id TEXT NOT NULL REFERENCES lookups (id),
  kind TEXT NOT NULL CHECK (kind IN ('RESERVE', 'CAPTURE', 'RELEASE')),
  cents INTEGER NOT NULL CHECK (cents > 0),
  idempotency_key TEXT NOT NULL,
  session_id TEXT,
  payment_source TEXT,
  receipt_digest TEXT,
  at TEXT NOT NULL
) STRICT;
-- One reserve per lookup, and each kind of entry at most once per idempotency key.
CREATE UNIQUE INDEX ledger_one_reserve_per_lookup ON ledger (lookup_id) WHERE kind = 'RESERVE';
CREATE UNIQUE INDEX ledger_key_once_per_kind ON ledger (idempotency_key, kind);
CREATE INDEX ledger_case ON ledger (case_id);

CREATE TRIGGER ledger_is_append_only_update BEFORE UPDATE ON ledger
BEGIN
  SELECT RAISE(ABORT, 'ledger entries are never changed');
END;
CREATE TRIGGER ledger_is_append_only_delete BEFORE DELETE ON ledger
BEGIN
  SELECT RAISE(ABORT, 'ledger entries are never deleted');
END;

CREATE TABLE evidence (
  id TEXT PRIMARY KEY,
  lookup_id TEXT NOT NULL REFERENCES lookups (id),
  source_name TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json) AND json_type(fields_json) = 'object'),
  raw_digest TEXT NOT NULL
) STRICT;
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
) STRICT;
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
) STRICT;

CREATE TABLE referees (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases (id),
  contact_enc TEXT NOT NULL,
  consent_id TEXT NOT NULL REFERENCES consents (id),
  state TEXT NOT NULL
) STRICT;
