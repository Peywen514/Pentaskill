-- Apply only after isolated validation; never apply automatically on deployment.
CREATE TABLE coaching_quotes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  course_id TEXT REFERENCES courses(id),
  course_title TEXT,
  description TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9999999),
  credits INTEGER NOT NULL CHECK(credits BETWEEN 0 AND 1000),
  expires_at INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK(course_id IS NOT NULL OR credits > 0)
);
CREATE INDEX coaching_quotes_user ON coaching_quotes(user_id,created_at DESC);
