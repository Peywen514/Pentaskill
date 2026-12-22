-- New requests are separate from existing bookings and do not reserve credits.
CREATE TABLE coaching_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  topic TEXT NOT NULL CHECK(length(topic) <= 500),
  status TEXT NOT NULL CHECK(status IN ('pending','confirmed','cancelled')),
  booking_id TEXT UNIQUE REFERENCES coaching_bookings(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE coaching_request_preferences (
  request_id TEXT NOT NULL REFERENCES coaching_requests(id),
  day TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('morning','afternoon','evening')),
  PRIMARY KEY(request_id,day,period)
);
CREATE TABLE coaching_booking_end_times (
  booking_id TEXT PRIMARY KEY REFERENCES coaching_bookings(id),
  ends_at INTEGER NOT NULL
);
CREATE INDEX coaching_requests_user ON coaching_requests(user_id,created_at);
