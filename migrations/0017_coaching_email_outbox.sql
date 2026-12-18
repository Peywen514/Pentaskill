-- Queue future notifications only; existing records are not backfilled or sent.
CREATE TABLE coaching_email_outbox (
  notification_id TEXT PRIMARY KEY REFERENCES coaching_notifications(id),
  status TEXT NOT NULL CHECK(status IN ('pending','sending','sent','blocked','uncertain','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  lease_until INTEGER,
  claim_token TEXT,
  provider_message_id TEXT,
  last_error_code TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX coaching_email_due ON coaching_email_outbox(status,next_attempt_at);
CREATE TRIGGER coaching_notification_enqueue_email AFTER INSERT ON coaching_notifications BEGIN
  INSERT INTO coaching_email_outbox(notification_id,status,next_attempt_at,updated_at)
  VALUES(NEW.id,'pending',NEW.created_at,NEW.created_at);
END;
