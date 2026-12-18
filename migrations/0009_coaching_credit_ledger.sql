-- Isolated validation first. A ledger entry records both available and reserved changes.
CREATE TABLE coaching_credit_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('grant','reserve','consume','release','refund')),
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000),
  reference_id TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  created_at INTEGER NOT NULL,
  UNIQUE(kind, reference_id)
);
CREATE INDEX coaching_credit_ledger_user ON coaching_credit_ledger(user_id, created_at, id);
-- A reservation may only be resolved once, even if notifications are retried.
CREATE UNIQUE INDEX coaching_credit_reservation_resolution ON coaching_credit_ledger(reference_id)
  WHERE kind IN ('consume','release');

CREATE TRIGGER coaching_credit_validate BEFORE INSERT ON coaching_credit_ledger
BEGIN
  SELECT CASE WHEN NEW.kind='reserve' AND NEW.quantity > COALESCE((
    SELECT SUM(CASE kind WHEN 'grant' THEN quantity WHEN 'refund' THEN quantity
      WHEN 'reserve' THEN -quantity WHEN 'release' THEN quantity ELSE 0 END)
    FROM coaching_credit_ledger WHERE user_id=NEW.user_id),0)
    THEN RAISE(ABORT, 'insufficient available credits') END;
  SELECT CASE WHEN NEW.kind IN ('consume','release') AND NOT EXISTS (
    SELECT 1 FROM coaching_credit_ledger WHERE kind='reserve' AND reference_id=NEW.reference_id
      AND user_id=NEW.user_id AND quantity=NEW.quantity)
    THEN RAISE(ABORT, 'reservation not found') END;
  SELECT CASE WHEN NEW.kind='refund' AND NOT EXISTS (
    SELECT 1 FROM coaching_credit_ledger WHERE kind='consume' AND reference_id=NEW.reference_id
      AND user_id=NEW.user_id AND quantity=NEW.quantity)
    THEN RAISE(ABORT, 'consumption not found') END;
END;

-- Entries are immutable: corrections are separate, traceable transactions.
CREATE TRIGGER coaching_credit_ledger_no_update BEFORE UPDATE ON coaching_credit_ledger
BEGIN SELECT RAISE(ABORT, 'credit ledger is immutable'); END;
CREATE TRIGGER coaching_credit_ledger_no_delete BEFORE DELETE ON coaching_credit_ledger
BEGIN SELECT RAISE(ABORT, 'credit ledger is immutable'); END;
