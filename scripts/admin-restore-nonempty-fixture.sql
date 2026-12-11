-- ONLY for the unbound restore-drill D1 039f907f-0afa-46d2-9bcb-f4a851888fd7.
-- The session is deliberately expired and the token hash is not a usable credential.
INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES ('restore-fixture-not-a-token','test-student',1,0);
INSERT INTO auth_limits(key,count,until_at) VALUES ('restore-fixture-not-an-ip',2,1);
INSERT INTO learning_assessments(user_id,answers,updated_at) VALUES ('test-student','[1,2,0,1,2,0]',1);
INSERT INTO learning_quests(user_id,stage_id,completed_at) VALUES ('test-student','beginner',1);
INSERT INTO course_entitlements(user_id,course_id,granted_by,granted_at,reason,revoked_at) VALUES ('test-student','49743e67-1589-436e-9653-a78e5f1a3022','test-owner',1,'restore fixture',NULL);
INSERT INTO course_progress(user_id,course_id,progress,updated_at) VALUES ('test-student','49743e67-1589-436e-9653-a78e5f1a3022',42,1);
