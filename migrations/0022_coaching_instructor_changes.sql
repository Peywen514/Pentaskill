-- Isolated preview only. No changes to existing booking or notification history.
CREATE TABLE coaching_instructor_changes (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES coaching_bookings(id),
  old_instructor_id TEXT NOT NULL REFERENCES users(id),
  new_instructor_id TEXT NOT NULL REFERENCES users(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  created_at INTEGER NOT NULL
);
CREATE TABLE coaching_instructor_change_notices (
  change_id TEXT NOT NULL REFERENCES coaching_instructor_changes(id),
  recipient_id TEXT NOT NULL REFERENCES users(id),
  recipient_role TEXT NOT NULL CHECK(recipient_role IN ('student','instructor','admin')),
  PRIMARY KEY(change_id,recipient_id)
);
CREATE INDEX coaching_change_notices_recipient ON coaching_instructor_change_notices(recipient_id,change_id);
