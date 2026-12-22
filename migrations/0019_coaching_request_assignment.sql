CREATE TABLE coaching_request_assignment (
  request_id TEXT PRIMARY KEY REFERENCES coaching_requests(id),
  instructor_id TEXT REFERENCES users(id),
  stage TEXT NOT NULL CHECK(stage IN ('unconfirmed','in_progress')),
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at INTEGER NOT NULL
);
