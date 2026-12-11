-- Synthetic records only. Execute exclusively on pentaskill-admin-isolated-test-20261211.
INSERT OR IGNORE INTO users(id,email,name,password_hash,role,active,created_at) VALUES
('test-student','student@example.test','測試學員','disabled','student',1,0),
('test-instructor','instructor@example.test','測試講師','disabled','instructor',1,0);
