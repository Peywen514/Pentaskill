-- Preserve all existing assignments while allowing explicit agreement before booking.
CREATE TABLE coaching_request_assignment_v2 (
  request_id TEXT PRIMARY KEY REFERENCES coaching_requests(id),
  instructor_id TEXT REFERENCES users(id),
  stage TEXT NOT NULL CHECK(stage IN ('unconfirmed','in_progress','agreed')),
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at INTEGER NOT NULL
);
INSERT INTO coaching_request_assignment_v2 SELECT request_id,instructor_id,stage,updated_by,updated_at FROM coaching_request_assignment;
DROP TABLE coaching_request_assignment;
ALTER TABLE coaching_request_assignment_v2 RENAME TO coaching_request_assignment;
