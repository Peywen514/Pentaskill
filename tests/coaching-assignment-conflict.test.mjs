import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {assignCoachingRequest} from '../server/coaching-requests.mjs';

test('兩個管理員以同一舊版本安排時後送者不能覆寫，並保留稽核',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,role TEXT,active INTEGER); CREATE TABLE coaching_requests(id TEXT PRIMARY KEY,status TEXT); CREATE TABLE admin_audit(id TEXT PRIMARY KEY,actor_id TEXT,action TEXT,target TEXT,detail TEXT,created_at INTEGER); INSERT INTO users VALUES('a','a@test','admin',1),('b','b@test','admin',1),('t1','t1@test','instructor',1),('t2','t2@test','instructor',1); INSERT INTO coaching_requests VALUES('r','pending'),('old','pending')");
    sql.exec(readFileSync(new URL('../migrations/0019_coaching_request_assignment.sql',import.meta.url),'utf8'));
    sql.exec("INSERT INTO coaching_request_assignment VALUES('old','t1','in_progress','a',1)");
    sql.exec(readFileSync(new URL('../migrations/0026_coaching_assignment_revision.sql',import.meta.url),'utf8'));
    assert.equal(sql.prepare("SELECT revision FROM coaching_request_assignment WHERE request_id='old'").get().revision,'old');
    const db={prepare(q){return {values:[],bind(...v){this.values=v;return this},async all(){return {results:sql.prepare(q).all(...this.values)}}}},async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
    const a={id:'a',email:'a@test'},b={id:'b',email:'b@test'},base={id:'r',instructorId:'t1',stage:'in_progress',expectedRevision:null};
    const first=await assignCoachingRequest(db,a,base,1000);assert.ok(first.revision);
    await assert.rejects(assignCoachingRequest(db,b,{...base,instructorId:'t2'},1000),e=>e.status===409);
    const second=await assignCoachingRequest(db,a,{...base,expectedRevision:first.revision},1000);assert.notEqual(first.revision,second.revision);
    await assert.rejects(assignCoachingRequest(db,b,{...base,instructorId:'t2',expectedRevision:first.revision},1000),e=>e.status===409);
    const saved=sql.prepare("SELECT instructor_id,stage,revision FROM coaching_request_assignment WHERE request_id='r'").get();assert.equal(saved.instructor_id,'t1');assert.equal(saved.stage,'in_progress');assert.equal(saved.revision,second.revision);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM admin_audit WHERE target='r'").get().n,2);
    await assert.rejects(assignCoachingRequest(db,a,{id:'r',instructorId:'t1',stage:'in_progress'},1000),e=>e.status===400);
  }finally{sql.close()}
});
