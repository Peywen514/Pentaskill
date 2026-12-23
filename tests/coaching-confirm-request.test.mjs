import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {assignCoachingRequest,confirmCoachingRequest} from '../server/coaching-requests.mjs';
import {completeCoaching} from '../server/coaching-bookings.mjs';

test('確認需求原子保留堂數，衝突及堂數不足時不產生預約',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,role TEXT,active INTEGER,email TEXT); INSERT INTO users VALUES('s','學員','student',1,'s@test'),('s2','學員二','student',1,'s2@test'),('t','老師','instructor',1,'t@test'),('a','管理','admin',1,'a@test')");
    sql.exec('CREATE TABLE admin_audit(id TEXT PRIMARY KEY,actor_id TEXT,action TEXT,target TEXT,detail TEXT,created_at INTEGER)');
    for(const f of ['0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql','0016_coaching_notifications.sql','0017_coaching_email_outbox.sql','0018_coaching_requests.sql','0019_coaching_request_assignment.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    const db={prepare(q){return {values:[],bind(...v){this.values=v;return this},async all(){return {results:sql.prepare(q).all(...this.values)}}}},async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
    const now=1800000000000,start=now+86400000,actor={id:'a',email:'a@test'};
    sql.exec("INSERT INTO coaching_credit_ledger VALUES('grant','s','grant',1,'order',NULL,'合成',0); INSERT INTO coaching_credit_lots VALUES('grant',2000000000000); INSERT INTO coaching_requests VALUES('r1','s','','pending',NULL,1,1),('r2','s2','','pending',NULL,1,1); INSERT INTO coaching_request_assignment VALUES('r1','t','in_progress','a',1),('r2','t','in_progress','a',1)");
    sql.exec(readFileSync(new URL('../migrations/0020_coaching_assignment_confirmed.sql',import.meta.url),'utf8'));
    assert.equal(sql.prepare("SELECT stage FROM coaching_request_assignment WHERE request_id='r1'").get().stage,'in_progress');
    await assert.rejects(confirmCoachingRequest(db,actor,{id:'r1',startsAt:start,endsAt:start+7200000},now),e=>e.status===409);
    await assert.rejects(assignCoachingRequest(db,actor,{id:'r1',instructorId:null,stage:'agreed'},now));
    await assignCoachingRequest(db,actor,{id:'r1',instructorId:'t',stage:'agreed'},now);
    await assignCoachingRequest(db,actor,{id:'r2',instructorId:'t',stage:'agreed'},now);
    const b=await confirmCoachingRequest(db,actor,{id:'r1',startsAt:start,endsAt:start+7200000},now);
    assert.equal(sql.prepare("SELECT status FROM coaching_requests WHERE id='r1'").get().status,'confirmed');
    assert.equal(sql.prepare("SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=?").get(b.id).ends_at,start+7200000);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_credit_ledger WHERE kind='reserve'").get().n,1);
    assert.deepEqual(sql.prepare('SELECT action FROM admin_audit ORDER BY action').all().map(r=>r.action),['coaching.request.assign','coaching.request.assign','coaching.request.confirm']);
    assert.deepEqual(sql.prepare('SELECT recipient_id FROM coaching_notifications ORDER BY recipient_id').all().map(r=>r.recipient_id),['a','t']);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_email_outbox').get().n,2);
    await assert.rejects(confirmCoachingRequest(db,actor,{id:'r2',startsAt:start+3600000,endsAt:start+10800000},now),e=>e.status===409);
    await assert.rejects(confirmCoachingRequest(db,actor,{id:'r2',startsAt:start+10800000,endsAt:start+14400000},now),e=>e.status===409);
    assert.equal(sql.prepare("SELECT status FROM coaching_requests WHERE id='r2'").get().status,'pending');
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_bookings').get().n,1);
    await assert.rejects(confirmCoachingRequest(db,actor,{id:'r1',startsAt:start,endsAt:start+7200000},now),e=>e.status===409);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_notifications').get().n,2);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM admin_audit').get().n,3);
    sql.exec("INSERT INTO coaching_credit_ledger VALUES('grant2','s2','grant',1,'order2',NULL,'合成',0); INSERT INTO coaching_credit_lots VALUES('grant2',2000000000000); CREATE TRIGGER synthetic_notification_failure BEFORE INSERT ON coaching_notifications BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
    await assert.rejects(confirmCoachingRequest(db,actor,{id:'r2',startsAt:start+10800000,endsAt:start+14400000},now),/synthetic failure/);
    assert.equal(sql.prepare("SELECT status FROM coaching_requests WHERE id='r2'").get().status,'pending');
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_bookings').get().n,1);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_credit_ledger WHERE kind='reserve'").get().n,1);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM admin_audit').get().n,3);
    await assert.rejects(completeCoaching(db,actor,{id:b.id,reason:'合成確認'},start+3600000,true),e=>e.status===409);
    await completeCoaching(db,actor,{id:b.id,reason:'合成確認'},start+7200000,true);
    assert.equal(sql.prepare('SELECT status FROM coaching_bookings WHERE id=?').get(b.id).status,'completed');
  }finally{sql.close()}
});
