import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {changeCoachingInstructor,listInstructorChangeNotices,markInstructorChangeNoticeRead} from '../server/coaching-instructor-changes.mjs';
import {listCoachingNotifications} from '../server/coaching-bookings.mjs';

test('更換講師保留堂數及時間，核對衝堂、身分、狀態並通知相關帳號',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,role TEXT,active INTEGER,email TEXT); CREATE TABLE admin_audit(id TEXT PRIMARY KEY,actor_id TEXT,action TEXT,target TEXT,detail TEXT,created_at INTEGER); INSERT INTO users VALUES('s','學員','student',1,'s@test'),('x','其他學員','student',1,'x@test'),('t','原講師','instructor',1,'t@test'),('n','新講師','instructor',1,'n@test'),('a','管理員','admin',1,'a@test')");
    for(const f of ['0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql','0016_coaching_notifications.sql','0018_coaching_requests.sql','0019_coaching_request_assignment.sql','0022_coaching_instructor_changes.sql','0023_instructor_change_times.sql','0024_instructor_change_email_outbox.sql','0025_instructor_change_notice_read.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    const db={prepare(q){return {values:[],bind(...v){this.values=v;return this},async all(){return {results:sql.prepare(q).all(...this.values)}}}},async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
    const now=1800000000000,start=now+86400000,actor={id:'a',email:'a@test'},input={id:'b',expectedInstructorId:'t',instructorId:'n',reason:'臨時調整'};
    sql.prepare("INSERT INTO coaching_bookings VALUES('b','s','t',?,'合成課程','reserved',0,0)").run(start);
    sql.prepare("INSERT INTO coaching_booking_end_times VALUES('b',?)").run(start+7200000);
    sql.exec("INSERT INTO coaching_credit_ledger VALUES('grant','s','grant',1,'order',NULL,'合成',0); INSERT INTO coaching_credit_lots VALUES('grant',2000000000000); INSERT INTO coaching_credit_ledger VALUES('reserve','s','reserve',1,'b','s','合成',1); INSERT INTO coaching_requests VALUES('r','s','','confirmed','b',1,1); INSERT INTO coaching_request_assignment VALUES('r','t','in_progress','a',1)");
    sql.prepare("INSERT INTO coaching_bookings VALUES('conflict','x','n',?,'合成課程','reserved',0,0)").run(start+3600000);
    await assert.rejects(changeCoachingInstructor(db,actor,input,now),e=>e.status===409);
    sql.exec("UPDATE coaching_bookings SET status='cancelled' WHERE id='conflict'");
    await assert.rejects(changeCoachingInstructor(db,{id:'a',email:'wrong@test'},input,now),e=>e.status===409);
    sql.exec("CREATE TRIGGER synthetic_notice_failure BEFORE INSERT ON coaching_instructor_change_notices BEGIN SELECT RAISE(ABORT,'synthetic notice failure'); END");
    await assert.rejects(changeCoachingInstructor(db,actor,input,now),/synthetic notice failure/);
    assert.equal(sql.prepare("SELECT instructor_id FROM coaching_bookings WHERE id='b'").get().instructor_id,'t');
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_instructor_changes').get().n,0);
    sql.exec('DROP TRIGGER synthetic_notice_failure');
    sql.exec("CREATE TRIGGER synthetic_queue_failure BEFORE INSERT ON coaching_change_email_outbox BEGIN SELECT RAISE(ABORT,'synthetic queue failure'); END");
    await assert.rejects(changeCoachingInstructor(db,actor,input,now),/synthetic queue failure/);
    assert.equal(sql.prepare("SELECT instructor_id FROM coaching_bookings WHERE id='b'").get().instructor_id,'t');
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_instructor_changes').get().n,0);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM admin_audit').get().n,0);
    sql.exec('DROP TRIGGER synthetic_queue_failure');
    await changeCoachingInstructor(db,actor,input,now);
    const booking=sql.prepare("SELECT instructor_id,starts_at,status FROM coaching_bookings WHERE id='b'").get();assert.equal(booking.instructor_id,'n');assert.equal(booking.starts_at,start);assert.equal(booking.status,'reserved');
    assert.equal(sql.prepare("SELECT instructor_id FROM coaching_request_assignment WHERE request_id='r'").get().instructor_id,'n');
    assert.equal(sql.prepare("SELECT grant_id FROM coaching_credit_allocations WHERE booking_id='b'").get().grant_id,'grant');
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_credit_ledger WHERE kind='reserve'").get().n,1);
    assert.deepEqual(sql.prepare('SELECT recipient_id FROM coaching_instructor_change_notices ORDER BY recipient_id').all().map(x=>x.recipient_id),['a','n','s','t']);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_change_email_outbox WHERE status='pending'").get().n,4);
    assert.equal((await listInstructorChangeNotices(db,{id:'s'})).notices[0].newInstructor,'新講師');
    const oldNotice=(await listInstructorChangeNotices(db,{id:'t'})).notices[0];
    assert.deepEqual(oldNotice,{id:oldNotice.id,createdAt:now,readAt:null,formerInstructor:true,startsAt:start,endsAt:start+7200000,studentName:'學員'});
    await assert.rejects(markInstructorChangeNoticeRead(db,{id:'x'},oldNotice.id,now+1),e=>e.status===404);
    await markInstructorChangeNoticeRead(db,{id:'t'},oldNotice.id,now+1);await markInstructorChangeNoticeRead(db,{id:'t'},oldNotice.id,now+2);
    assert.equal((await listInstructorChangeNotices(db,{id:'t'})).notices[0].readAt,now+1);
    assert.equal((await listInstructorChangeNotices(db,{id:'s'})).notices[0].readAt,null);
    sql.exec("UPDATE users SET active=0 WHERE id='n'");await assert.rejects(markInstructorChangeNoticeRead(db,{id:'n'},oldNotice.id,now+1),e=>e.status===404);sql.exec("UPDATE users SET active=1 WHERE id='n'");
    sql.prepare("UPDATE coaching_bookings SET starts_at=? WHERE id='b'").run(start+86400000);
    assert.equal((await listInstructorChangeNotices(db,{id:'t'})).notices[0].startsAt,start);
    sql.prepare("UPDATE coaching_bookings SET starts_at=? WHERE id='b'").run(start);
    sql.exec("INSERT INTO coaching_notifications(id,booking_id,recipient_id,recipient_role,event,created_at) VALUES('prior','b','t','instructor','reserved',1)");
    assert.equal((await listCoachingNotifications(db,{id:'t'})).notifications[0].instructorName,null);
    assert.equal((await listInstructorChangeNotices(db,{id:'n'})).notices[0].studentName,'學員');
    assert.equal((await listInstructorChangeNotices(db,{id:'a'})).notices[0].newInstructor,'新講師');
    assert.equal((await listInstructorChangeNotices(db,{id:'x'})).notices.length,0);
    await assert.rejects(changeCoachingInstructor(db,actor,input,now),e=>e.status===409);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_instructor_changes').get().n,1);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM admin_audit').get().n,1);
    const reverse={...input,expectedInstructorId:'n',instructorId:'t'};
    await assert.rejects(changeCoachingInstructor(db,actor,reverse,start),e=>e.status===409);
    sql.exec("UPDATE coaching_bookings SET status='completed' WHERE id='b'");
    await assert.rejects(changeCoachingInstructor(db,actor,reverse,now),e=>e.status===409);
    sql.exec("UPDATE coaching_bookings SET status='cancelled' WHERE id='b'");
    await assert.rejects(changeCoachingInstructor(db,actor,reverse,now),e=>e.status===409);
  }finally{sql.close()}
});

test('時間遷移保留既有講師異動並帶入當前預約時間',()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,starts_at INTEGER); CREATE TABLE coaching_booking_end_times(booking_id TEXT,ends_at INTEGER); CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('old'),('new'),('admin'); INSERT INTO coaching_bookings VALUES('b',1000); INSERT INTO coaching_booking_end_times VALUES('b',2000)");
    sql.exec(readFileSync(new URL('../migrations/0022_coaching_instructor_changes.sql',import.meta.url),'utf8'));
    sql.exec("INSERT INTO coaching_instructor_changes VALUES('change','b','old','new','admin','合成',1); INSERT INTO coaching_instructor_change_notices VALUES('change','old','instructor')");
    sql.exec(readFileSync(new URL('../migrations/0023_instructor_change_times.sql',import.meta.url),'utf8'));
    const row=sql.prepare("SELECT starts_at,ends_at FROM coaching_instructor_changes WHERE id='change'").get();assert.deepEqual({...row},{starts_at:1000,ends_at:2000});
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_instructor_change_notices').get().n,1);
    sql.exec(readFileSync(new URL('../migrations/0025_instructor_change_notice_read.sql',import.meta.url),'utf8'));
    assert.equal(sql.prepare("SELECT read_at FROM coaching_instructor_change_notices WHERE change_id='change'").get().read_at,null);
  }finally{sql.close()}
});
