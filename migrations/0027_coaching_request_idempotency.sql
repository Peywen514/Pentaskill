-- Existing requests are preserved and are not retroactively assigned client keys.
CREATE TABLE coaching_request_idempotency (
  user_id TEXT NOT NULL REFERENCES users(id),
  client_key TEXT NOT NULL,
  request_id TEXT NOT NULL UNIQUE REFERENCES coaching_requests(id),
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,client_key)
);
