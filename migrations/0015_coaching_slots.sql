-- Test-only schedule. Slots are retained when closed to preserve history.
CREATE TABLE coaching_slots (
  instructor_id TEXT NOT NULL REFERENCES users(id),
  starts_at INTEGER NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(instructor_id,starts_at)
);
CREATE UNIQUE INDEX coaching_bookings_student_slot ON coaching_bookings(user_id,starts_at) WHERE status='reserved';
