-- Video identifiers are private server-side metadata, not public catalog data.
CREATE TABLE IF NOT EXISTS course_videos (
  course_id TEXT NOT NULL REFERENCES courses(id),
  chapter_id TEXT NOT NULL,
  stream_video_id TEXT NOT NULL,
  PRIMARY KEY(course_id, chapter_id)
);
