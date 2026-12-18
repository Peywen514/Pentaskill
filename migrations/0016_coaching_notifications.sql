CREATE TABLE coaching_notifications (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES coaching_bookings(id),
  recipient_id TEXT NOT NULL REFERENCES users(id),
  recipient_role TEXT NOT NULL CHECK(recipient_role IN ('admin','instructor')),
  event TEXT NOT NULL CHECK(event IN ('reserved','cancelled')),
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  UNIQUE(booking_id,recipient_id,event)
);
CREATE INDEX coaching_notifications_recipient ON coaching_notifications(recipient_id,created_at DESC);
