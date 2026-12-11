-- Graph runs belong to the case they were made for. The output of the claim extractor quotes the document, so
-- it goes when the case is deleted; the request id stays, as the record that the run happened.

ALTER TABLE graph_runs ADD COLUMN case_id TEXT REFERENCES cases (id);
CREATE INDEX graph_runs_case ON graph_runs (case_id);

-- A valid run has an output; a run that was not valid keeps none.
CREATE TRIGGER graph_runs_insert_is_whole BEFORE INSERT ON graph_runs
WHEN (NEW.valid = 1) IS NOT (NEW.output_json IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'a graph run keeps an output exactly when it is valid');
END;

-- The only change a run allows is losing its output.
CREATE TRIGGER graph_runs_are_fixed BEFORE UPDATE ON graph_runs
WHEN NEW.id IS NOT OLD.id
  OR NEW.graph_id IS NOT OLD.graph_id
  OR NEW.input_digest IS NOT OLD.input_digest
  OR NEW.request_id IS NOT OLD.request_id
  OR NEW.latency_ms IS NOT OLD.latency_ms
  OR NEW.at IS NOT OLD.at
  OR NEW.case_id IS NOT OLD.case_id
  OR NEW.output_json IS NOT NULL
  OR NEW.valid IS NOT 0
BEGIN
  SELECT RAISE(ABORT, 'a graph run does not change; only its output can be removed');
END;

CREATE TRIGGER cases_delete_takes_graph_outputs AFTER UPDATE OF state ON cases
WHEN NEW.state = 'DELETED' AND OLD.state IS NOT 'DELETED'
BEGIN
  UPDATE graph_runs SET output_json = NULL, valid = 0 WHERE case_id = NEW.id AND output_json IS NOT NULL;
END;
