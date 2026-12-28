import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {listInstructorCoachingTimeIssues} from '../server/coaching-bookings.mjs';
import {workerApi} from '../server/worker.mjs';
import {AuthError} from '../server/auth-core.mjs';

test('講師待核對清單完整分頁並隔離其他講師與停權帳號',async()=>{
  const sql=new DatabaseSync(':memory:');try{
    sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,role TEXT,active INTEGER); INSERT INTO users VALUES('t','講師','instructor',1),('other','另一講師','instructor',1),('s','學員','student',1); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,user_id TEXT,instructor_id TEXT,starts_at INTEGER,status TEXT); CREATE TABLE coaching_booking_end_times(booking_id TEXT PRIMARY KEY,ends_at INTEGER); CREATE TABLE coaching_requests(booking_id TEXT)");
    const insert=sql.prepare('INSERT INTO coaching_bookings VALUES(?,?,?,?,?)'),bad=sql.prepare('INSERT INTO coaching_requests VALUES(?)');
    for(let n=0;n<206;n++){const id='b'+String(n).padStart(3,'0');insert.run(id,'s','t',1000+n,n===0?'cancelled':'reserved');bad.run(id)}
    insert.run('legacy','s','t',3000,'reserved');insert.run('other-booking','s','other',4000,'reserved');bad.run('other-booking');
    insert.run('malformed','s','t',5000,'reserved');sql.exec("INSERT INTO coaching_booking_end_times VALUES('malformed','bad-time')");
    const db={prepare(q){return {bind(...v){this.values=v;return this},async all(){return {results:sql.prepare(q).all(...this.values)}}}}};
    const seen=[];for(let page=1;page<=42;page++){const data=await listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams({page:String(page)}));assert.equal(data.total,207);assert.ok(data.bookings.length<=5);seen.push(...data.bookings.map(b=>b.id));if(page===1){assert.equal(data.bookings[0].id,'malformed');assert.equal(data.bookings[0].endsAt,null);assert.equal(data.bookings[0].requiresEndTime,true)}}
    assert.equal(new Set(seen).size,207);assert.ok(seen.includes('b000'));assert.ok(!seen.includes('legacy'));assert.ok(!seen.includes('other-booking'));
    assert.equal((await listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams('page=999'))).page,42);
    insert.run('newest','s','t',6000,'reserved');bad.run('newest');let focused=await listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams('page=1&focus=b202'));assert.equal(focused.page,2);assert.ok(focused.bookings.some(b=>b.id==='b202'));
    assert.equal((await listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams('page=1&focus=other-booking'))).page,1);sql.exec("DELETE FROM coaching_requests WHERE booking_id='b202'");focused=await listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams('page=1&focus=b202'));assert.equal(focused.page,1);
    for(const query of ['page=0','focus=bad%20id','focus=b001&focus=b002'])await assert.rejects(listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams(query)));
    const store={db,async requireRole(token,roles){const user=sql.prepare('SELECT id,role,active FROM users WHERE id=?').get(token);if(!user||!user.active)throw new AuthError('請先登入',401);if(!roles.includes(user.role))throw new AuthError('未授權',403);return user}};
    const req=(token,path='/api/instructor/coaching/time-issues?page=1')=>new Request('https://site.example'+path,{headers:{Cookie:token?'__Host-pentaskill_session='+token:''}}),env={CLOUD_PREVIEW:'true',COACHING_BOOKINGS_ENABLED:'true',COACHING_REQUESTS_ENABLED:'true'};
    assert.equal((await workerApi(req('s'),store,env)).status,403);assert.equal((await workerApi(req(''),store,env)).status,401);assert.equal((await workerApi(req('t'),store,{...env,COACHING_REQUESTS_ENABLED:'false'})).status,503);
    const own=await (await workerApi(req('other'),store,env)).json();assert.equal(own.total,1);assert.equal(own.bookings[0].id,'other-booking');
    sql.exec("UPDATE users SET active=0 WHERE id='t'");assert.equal((await workerApi(req('t'),store,env)).status,401);assert.equal((await listInstructorCoachingTimeIssues(db,{id:'t'},new URLSearchParams())).total,0);
  }finally{sql.close()}
});
