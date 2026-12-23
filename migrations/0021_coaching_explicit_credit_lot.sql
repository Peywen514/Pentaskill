-- Keep legacy allocation behavior when no lot was explicitly selected.
DROP TRIGGER coaching_lot_allocate;
CREATE TRIGGER coaching_lot_allocate AFTER INSERT ON coaching_credit_ledger WHEN NEW.kind='reserve' BEGIN
  INSERT INTO coaching_credit_allocations(booking_id,grant_id)
    SELECT b.id,l.grant_id FROM coaching_bookings b
    JOIN coaching_credit_lots l ON l.expires_at>b.starts_at
    JOIN coaching_credit_ledger g ON g.id=l.grant_id AND g.user_id=NEW.user_id AND g.created_at<=NEW.created_at
    WHERE b.id=NEW.reference_id AND b.user_id=NEW.user_id AND NEW.quantity=1
      AND NOT EXISTS(SELECT 1 FROM coaching_credit_allocations WHERE booking_id=b.id)
      AND g.quantity>(SELECT COUNT(*) FROM coaching_credit_allocations a WHERE a.grant_id=g.id
        AND NOT EXISTS(SELECT 1 FROM coaching_credit_ledger r WHERE r.reference_id=a.booking_id AND r.kind IN ('release','refund')))
    ORDER BY l.expires_at,g.created_at,g.id LIMIT 1;
  SELECT CASE WHEN NOT EXISTS(
    SELECT 1 FROM coaching_credit_allocations a JOIN coaching_bookings b ON b.id=a.booking_id
    JOIN coaching_credit_lots l ON l.grant_id=a.grant_id
    JOIN coaching_credit_ledger g ON g.id=l.grant_id AND g.kind='grant'
    WHERE a.booking_id=NEW.reference_id AND b.user_id=NEW.user_id AND g.user_id=NEW.user_id AND NEW.quantity=1
      AND g.created_at<=NEW.created_at AND l.expires_at>b.starts_at
      AND g.quantity >= (SELECT COUNT(*) FROM coaching_credit_allocations used WHERE used.grant_id=g.id
        AND NOT EXISTS(SELECT 1 FROM coaching_credit_ledger r WHERE r.reference_id=used.booking_id AND r.kind IN ('release','refund')))
  ) THEN RAISE(ABORT, 'no valid credit for booking') END;
END;
