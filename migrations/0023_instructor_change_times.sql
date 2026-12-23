-- Preserve the booking time as recorded when the instructor changes.
ALTER TABLE coaching_instructor_changes ADD COLUMN starts_at INTEGER;
ALTER TABLE coaching_instructor_changes ADD COLUMN ends_at INTEGER;
UPDATE coaching_instructor_changes SET starts_at=(SELECT starts_at FROM coaching_bookings WHERE id=booking_id),
  ends_at=(SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=coaching_instructor_changes.booking_id);
