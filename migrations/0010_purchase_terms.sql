CREATE TABLE purchase_terms_acceptances (
  merchant_trade_no TEXT PRIMARY KEY REFERENCES payment_orders(merchant_trade_no),
  user_id TEXT NOT NULL REFERENCES users(id),
  terms_version TEXT NOT NULL,
  accepted_at INTEGER NOT NULL
);
