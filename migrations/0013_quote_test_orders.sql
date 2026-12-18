-- Local test development only; no production payment settings.
CREATE TABLE quote_test_orders (
  merchant_trade_no TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL UNIQUE REFERENCES coaching_quotes(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  course_id TEXT REFERENCES courses(id),
  course_title TEXT,
  credits INTEGER NOT NULL CHECK(credits BETWEEN 0 AND 1000),
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9999999),
  terms_version TEXT NOT NULL,
  accepted_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','paid')),
  paid_at INTEGER,
  ecpay_trade_no TEXT UNIQUE
);
CREATE TABLE quote_test_course_entitlements (
  merchant_trade_no TEXT PRIMARY KEY REFERENCES quote_test_orders(merchant_trade_no),
  user_id TEXT NOT NULL REFERENCES users(id),
  course_id TEXT NOT NULL REFERENCES courses(id),
  granted_at INTEGER NOT NULL,
  revoked_at INTEGER
);
