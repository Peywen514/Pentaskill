-- Future change notices only; existing notices are not backfilled or sent.
CREATE TABLE coaching_change_email_outbox (
  change_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sending','sent','blocked','uncertain','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  lease_until INTEGER,
  claim_token TEXT,
  provider_message_id TEXT,
  last_error_code TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(change_id,recipient_id),
  FOREIGN KEY(change_id,recipient_id) REFERENCES coaching_instructor_change_notices(change_id,recipient_id)
);
CREATE INDEX coaching_change_email_due ON coaching_change_email_outbox(status,next_attempt_at);
CREATE TRIGGER coaching_change_enqueue_email AFTER INSERT ON coaching_instructor_change_notices BEGIN
  INSERT INTO coaching_change_email_outbox(change_id,recipient_id,status,next_attempt_at,updated_at)
  SELECT NEW.change_id,NEW.recipient_id,'pending',created_at,created_at FROM coaching_instructor_changes WHERE id=NEW.change_id;
END;
