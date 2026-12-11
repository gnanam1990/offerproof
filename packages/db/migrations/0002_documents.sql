-- The document of a case, stored sealed, and the key that opens it. The key is random per case and is stored
-- wrapped by the master key, which is not in the database. When a case is deleted its document and its key are
-- removed in the same statement: without the key nothing sealed for that case can be read again, here or in a
-- backup of the sealed bytes.

CREATE TABLE case_keys (
  case_id TEXT PRIMARY KEY REFERENCES cases (id),
  wrapped_key BLOB NOT NULL CHECK (length(wrapped_key) = 60),
  created_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TRIGGER case_keys_insert_is_new BEFORE INSERT ON case_keys
WHEN EXISTS (SELECT 1 FROM case_keys WHERE case_id = NEW.case_id)
  OR (SELECT state FROM cases WHERE id = NEW.case_id) IS 'DELETED'
BEGIN
  SELECT RAISE(ABORT, 'a case gets one key, once, while it exists');
END;

CREATE TRIGGER case_keys_are_fixed BEFORE UPDATE ON case_keys
BEGIN
  SELECT RAISE(ABORT, 'a case key is never changed');
END;

CREATE TRIGGER case_keys_go_with_the_case BEFORE DELETE ON case_keys
WHEN (SELECT state FROM cases WHERE id = OLD.case_id) IS NOT 'DELETED'
BEGIN
  SELECT RAISE(ABORT, 'a case key is removed only when its case is deleted');
END;

CREATE TABLE documents (
  case_id TEXT PRIMARY KEY REFERENCES case_keys (case_id),
  format TEXT NOT NULL CHECK (format IN ('TEXT', 'TXT', 'PDF', 'DOCX')),
  -- Normalized, redacted text, sealed with the case key.
  text_sealed BLOB NOT NULL CHECK (length(text_sealed) > 28),
  text_chars INTEGER NOT NULL CHECK (text_chars > 0),
  redactions_json TEXT NOT NULL CHECK (json_valid(redactions_json) AND json_type(redactions_json) = 'array'),
  -- The uploaded bytes, sealed. Present only when the owner asked to keep the original.
  raw_sealed BLOB CHECK (raw_sealed IS NULL OR length(raw_sealed) > 28),
  created_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TRIGGER documents_insert_is_new BEFORE INSERT ON documents
WHEN EXISTS (SELECT 1 FROM documents WHERE case_id = NEW.case_id)
BEGIN
  SELECT RAISE(ABORT, 'a case has one document, inserted once');
END;

-- The only change a document allows is dropping the kept original.
CREATE TRIGGER documents_are_fixed BEFORE UPDATE ON documents
WHEN NEW.case_id IS NOT OLD.case_id
  OR NEW.format IS NOT OLD.format
  OR NEW.text_sealed IS NOT OLD.text_sealed
  OR NEW.text_chars IS NOT OLD.text_chars
  OR NEW.redactions_json IS NOT OLD.redactions_json
  OR NEW.created_at IS NOT OLD.created_at
  OR NEW.raw_sealed IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'a document does not change; only its kept original can be dropped');
END;

CREATE TRIGGER documents_go_with_the_case BEFORE DELETE ON documents
WHEN (SELECT state FROM cases WHERE id = OLD.case_id) IS NOT 'DELETED'
BEGIN
  SELECT RAISE(ABORT, 'a document is removed only when its case is deleted');
END;

CREATE TRIGGER cases_delete_takes_document_and_key AFTER UPDATE OF state ON cases
WHEN NEW.state = 'DELETED' AND OLD.state IS NOT 'DELETED'
BEGIN
  DELETE FROM documents WHERE case_id = NEW.id;
  DELETE FROM case_keys WHERE case_id = NEW.id;
END;
