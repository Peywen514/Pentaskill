-- Local development; do not apply to production without a separate migration review.
CREATE TABLE cloud_cart_items (
  user_id TEXT NOT NULL REFERENCES users(id),
  course_id TEXT NOT NULL REFERENCES courses(id),
  kind TEXT NOT NULL CHECK(kind IN ('recorded','coaching')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,course_id,kind)
);
