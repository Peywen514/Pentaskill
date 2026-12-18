-- For isolated testing only; the credit expiry model must be completed before enabling.
CREATE TABLE coaching_bookings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  instructor_id TEXT NOT NULL REFERENCES users(id),
  starts_at INTEGER NOT NULL,
  topic TEXT NOT NULL CHECK(length(topic) BETWEEN 4 AND 500),
  status TEXT NOT NULL CHECK(status IN ('reserved','cancelled','completed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX coaching_bookings_instructor_slot ON coaching_bookings(instructor_id,starts_at) WHERE status='reserved';
CREATE INDEX coaching_bookings_user ON coaching_bookings(user_id,starts_at);
