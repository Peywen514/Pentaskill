-- Existing notifications remain unread until their recipient marks them read.
ALTER TABLE coaching_instructor_change_notices ADD COLUMN read_at INTEGER;
