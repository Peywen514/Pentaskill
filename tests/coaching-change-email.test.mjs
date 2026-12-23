import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {processSyntheticChangeEmails,listChangeEmailStatus} from '../server/coaching-change-email.mjs';

function fixture(){
  const sql=new DatabaseSync(':memory:');sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,active INTEGER,email_verified INTEGER); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,starts_at INTEGER); CREATE TABLE coaching_booking_end_times(booking_id TEXT,ends_at INTEGER); INSERT INTO users VALUES('student','合成學員','student@example.test','student',1,1),('old','原講師','old@example.test','instructor',1,1),('new','新講師','new@example.test','instructor',1,1),('admin','管理員','admin@example.test','admin',1,1); INSERT INTO coaching_bookings VALUES('b',1800000000000)");
  for(const f of ['0022_coaching_instructor_changes.sql','0023_instructor_change_times.sql','0024_instructor_change_email_outbox.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
  sql.exec("INSERT INTO coaching_instructor_changes(id,booking_id,old_instructor_id,new_instructor_id,actor_id,reason,created_at,starts_at) VALUES('c','b','old','new','admin','合成',10,1800000000000); INSERT INTO coaching_instructor_change_notices VALUES('c','student','student'),('c','old','instructor'),('c','new','instructor'),('c','admin','admin')");
  const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};return {sql,db};
}
const config=send=>({CLOUD_PREVIEW:'true',COACHING_INSTRUCTOR_CHANGE_ENABLED:'true',COACHING_EMAIL_ENABLED:'true',COACHING_CHANGE_EMAIL_TEST_ENABLED:'true',COACHING_EMAIL_TEST_RECIPIENTS:'old@example.test,student@example.test',COACHING_EMAIL_FROM:'sender@example.test',COACHING_EMAIL_SITE_ORIGIN:'https://preview.example.test',EMAIL:{send}});

test('更換講師郵件僅模擬寄給白名單且已驗證帳號，不重寄也不洩漏講師姓名',async()=>{
  const {sql,db}=fixture();try{
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_change_email_outbox WHERE status='pending'").get().n,4);
    const sent=[],env=config(async message=>{sent.push(message);return {messageId:'synthetic-id'}});
    assert.equal((await processSyntheticChangeEmails(db,{...env,COACHING_CHANGE_EMAIL_TEST_ENABLED:'false'},100)).disabled,true);
    assert.equal((await processSyntheticChangeEmails(db,{...env,COACHING_EMAIL_TEST_RECIPIENTS:'real@example.com'},100)).disabled,true);
    await processSyntheticChangeEmails(db,env,100);await processSyntheticChangeEmails(db,env,200);
    assert.deepEqual(sent.map(m=>m.to).sort(),['old@example.test','student@example.test']);
    assert.ok(sent.every(m=>!m.text.includes('新講師')&&!m.text.includes('合成學員')));
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_change_email_outbox WHERE status='sent'").get().n,2);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_change_email_outbox WHERE status='blocked'").get().n,2);
    assert.equal((await listChangeEmailStatus(db)).items.length,4);
  }finally{sql.close()}
});

test('未驗證與停權不寄信，結果不明及逾期領取不自動重寄',async()=>{
  {const {sql,db}=fixture();try{sql.exec("UPDATE users SET email_verified=0 WHERE id='old'; UPDATE users SET active=0 WHERE id='student'");let calls=0;await processSyntheticChangeEmails(db,config(async()=>{calls++;return {messageId:'x'}}),100);assert.equal(calls,0);assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_change_email_outbox WHERE status='blocked'").get().n,4)}finally{sql.close()}}
  {const {sql,db}=fixture();try{let calls=0;const env=config(async()=>{calls++;throw Error('synthetic uncertain')});await processSyntheticChangeEmails(db,env,100);await processSyntheticChangeEmails(db,env,500000);assert.equal(calls,2);assert.equal(sql.prepare("SELECT COUNT(*) n FROM coaching_change_email_outbox WHERE status='uncertain'").get().n,2)}finally{sql.close()}}
  {const {sql,db}=fixture();try{sql.exec("UPDATE coaching_change_email_outbox SET status='sending',claim_token='crash',lease_until=50 WHERE recipient_id='old'");let calls=0;await processSyntheticChangeEmails(db,config(async()=>{calls++;return {messageId:'ok'}}),100);assert.equal(sql.prepare("SELECT status FROM coaching_change_email_outbox WHERE recipient_id='old'").get().status,'uncertain');assert.equal(calls,1)}finally{sql.close()}}
});

test('限流可延後重試，不補寄遷移前的歷史通知',async()=>{
  const {sql,db}=fixture();try{
    let calls=0;const env=config(async()=>{calls++;if(calls===1)throw Object.assign(new Error('synthetic'),{code:'E_RATE_LIMIT_EXCEEDED'});return {messageId:'ok'}});
    env.COACHING_EMAIL_TEST_RECIPIENTS='old@example.test';await processSyntheticChangeEmails(db,env,100);assert.equal(sql.prepare("SELECT status FROM coaching_change_email_outbox WHERE recipient_id='old'").get().status,'pending');
    await processSyntheticChangeEmails(db,env,300099);assert.equal(calls,1);await processSyntheticChangeEmails(db,env,300100);assert.equal(calls,2);
    assert.equal(sql.prepare("SELECT status FROM coaching_change_email_outbox WHERE recipient_id='old'").get().status,'sent');
  }finally{sql.close()}
  const old=new DatabaseSync(':memory:');try{old.exec("CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b'),('s'); INSERT INTO coaching_bookings VALUES('book')");old.exec(readFileSync(new URL('../migrations/0022_coaching_instructor_changes.sql',import.meta.url),'utf8'));old.exec("INSERT INTO coaching_instructor_changes VALUES('c','book','a','b','a','test',1); INSERT INTO coaching_instructor_change_notices VALUES('c','s','student')");old.exec(readFileSync(new URL('../migrations/0024_instructor_change_email_outbox.sql',import.meta.url),'utf8'));assert.equal(old.prepare('SELECT COUNT(*) n FROM coaching_change_email_outbox').get().n,0)}finally{old.close()}
});
