-- Existing assignments retain their data and receive an initial comparison token.
ALTER TABLE coaching_request_assignment ADD COLUMN revision TEXT;
UPDATE coaching_request_assignment SET revision=request_id WHERE revision IS NULL;
