-- Separate finance ledger; do not apply to production without a reviewed rollout.
CREATE TABLE IF NOT EXISTS finance_records (
 id TEXT PRIMARY KEY,
 month TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('income','instructor','employee','expense')),
 income_type TEXT CHECK(income_type IN ('recorded','individual','custom','dispatch','other')),
 course_id TEXT REFERENCES courses(id),
 pay_method TEXT CHECK(pay_method IN ('hourly','share')),
 worked_minutes INTEGER,
 hourly_rate INTEGER,
 source_income_id TEXT REFERENCES finance_records(id),
 payee_user_id TEXT REFERENCES users(id),
 amount INTEGER NOT NULL CHECK(amount > 0),
 note TEXT NOT NULL DEFAULT '',
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at INTEGER NOT NULL,
 voided_by TEXT REFERENCES users(id),
 voided_at INTEGER,
 void_reason TEXT,
 CHECK((voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND length(void_reason)>0)),
 CHECK((kind IN ('instructor','employee') AND payee_user_id IS NOT NULL) OR (kind IN ('income','expense') AND payee_user_id IS NULL)),
 CHECK((kind='income' AND income_type IS NOT NULL) OR (kind<>'income' AND income_type IS NULL)),
 CHECK(kind IN ('income','instructor') OR course_id IS NULL),
 CHECK((kind='instructor' AND pay_method='hourly' AND worked_minutes>0 AND hourly_rate>0 AND source_income_id IS NULL) OR (kind='instructor' AND pay_method='share' AND source_income_id IS NOT NULL AND worked_minutes IS NULL AND hourly_rate IS NULL) OR (kind<>'instructor' AND pay_method IS NULL AND worked_minutes IS NULL AND hourly_rate IS NULL AND source_income_id IS NULL))
);
CREATE INDEX IF NOT EXISTS finance_records_month ON finance_records(month,kind);
CREATE INDEX IF NOT EXISTS finance_records_payee ON finance_records(payee_user_id,month);
CREATE UNIQUE INDEX IF NOT EXISTS finance_active_share ON finance_records(source_income_id) WHERE source_income_id IS NOT NULL AND voided_at IS NULL;
