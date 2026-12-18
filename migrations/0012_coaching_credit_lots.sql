-- Local development only. Existing grants must be reconciled before enabling.
CREATE TABLE coaching_credit_lots (
  grant_id TEXT PRIMARY KEY REFERENCES coaching_credit_ledger(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE coaching_credit_allocations (
  booking_id TEXT PRIMARY KEY REFERENCES coaching_bookings(id),
  grant_id TEXT NOT NULL REFERENCES coaching_credit_lots(grant_id)
);
CREATE TRIGGER coaching_lot_validate BEFORE INSERT ON coaching_credit_lots BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM coaching_credit_ledger WHERE id=NEW.grant_id AND kind='grant' AND created_at<NEW.expires_at)
    THEN RAISE(ABORT, 'invalid credit grant') END;
END;
CREATE TRIGGER coaching_lot_allocate AFTER INSERT ON coaching_credit_ledger WHEN NEW.kind='reserve' BEGIN
  INSERT INTO coaching_credit_allocations(booking_id,grant_id)
    SELECT b.id,l.grant_id FROM coaching_bookings b
    JOIN coaching_credit_lots l ON l.expires_at>b.starts_at
    JOIN coaching_credit_ledger g ON g.id=l.grant_id AND g.user_id=NEW.user_id AND g.created_at<=NEW.created_at
    WHERE b.id=NEW.reference_id AND b.user_id=NEW.user_id AND NEW.quantity=1
      AND g.quantity>(SELECT COUNT(*) FROM coaching_credit_allocations a
        WHERE a.grant_id=g.id AND NOT EXISTS (SELECT 1 FROM coaching_credit_ledger r
          WHERE r.reference_id=a.booking_id AND r.kind IN ('release','refund')))
    ORDER BY l.expires_at,g.created_at,g.id LIMIT 1;
  SELECT CASE WHEN changes()=0 THEN RAISE(ABORT, 'no valid credit for booking') END;
END;
CREATE TRIGGER coaching_lot_no_update BEFORE UPDATE ON coaching_credit_lots BEGIN SELECT RAISE(ABORT, 'credit lot is immutable'); END;
CREATE TRIGGER coaching_lot_no_delete BEFORE DELETE ON coaching_credit_lots BEGIN SELECT RAISE(ABORT, 'credit lot is immutable'); END;
CREATE TRIGGER coaching_allocation_no_update BEFORE UPDATE ON coaching_credit_allocations BEGIN SELECT RAISE(ABORT, 'credit allocation is immutable'); END;
CREATE TRIGGER coaching_allocation_no_delete BEFORE DELETE ON coaching_credit_allocations BEGIN SELECT RAISE(ABORT, 'credit allocation is immutable'); END;
