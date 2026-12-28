import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {listPersonalCoachingCalendar} from '../server/coaching-bookings.mjs';

test('學員與講師行事曆按台北月份及身分隔離，超過舊上限並明示新上限',async()=>{
  const sql=new DatabaseSync(':memory:');try{
    sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,role TEXT,active INTEGER); INSERT INTO users VALUES('s1','學員一','student',1),('s2','學員二','student',1),('t1','講師一','instructor',1),('t2','講師二','instructor',1); CREATE TABLE coaching_bookings(id TEXT,user_id TEXT,instructor_id TEXT,starts_at INTEGER,status TEXT,topic TEXT); CREATE TABLE coaching_booking_end_times(booking_id TEXT,ends_at INTEGER); CREATE TABLE coaching_requests(booking_id TEXT)");
    const db={prepare(query){return {bind(...args){this.args=args;return this},async all(){return {results:sql.prepare(query).all(...this.args)}}}}},insert=sql.prepare('INSERT INTO coaching_bookings VALUES(?,?,?,?,?,?)'),start=Date.parse('2027-01-01T00:00:00+08:00'),end=Date.parse('2027-02-01T00:00:00+08:00');
    for(let n=0;n<205;n++)insert.run('b'+n,'s1','t1',start+n*1000,'reserved','不應洩漏');insert.run('other','s2','t1',start+210000,'completed','不應洩漏');insert.run('different','s1','t2',start+211000,'reserved','不應洩漏');insert.run('cancel','s1','t1',start+212000,'cancelled','不應洩漏');insert.run('before','s1','t1',start-1,'reserved','不應洩漏');insert.run('end','s1','t1',end,'reserved','不應洩漏');sql.prepare('INSERT INTO coaching_booking_end_times VALUES(?,?)').run('b0',start+7200000);
    sql.exec("INSERT INTO coaching_requests VALUES('b1')");let result=await listPersonalCoachingCalendar(db,{id:'s1'},'2027-01','student');assert.equal(result.bookings.length,206);assert.equal(result.hasMore,false);assert.equal(result.bookings[0].endsAt,start+7200000);assert.equal(result.bookings[1].requiresEndTime,true);assert.equal(result.bookings[0].requiresEndTime,false);assert.ok(result.bookings.every(b=>b.id!=='other'&&b.id!=='cancel'&&!Object.hasOwn(b,'studentName')&&!Object.hasOwn(b,'topic')));
    result=await listPersonalCoachingCalendar(db,{id:'t1'},'2027-01','instructor');assert.equal(result.bookings.length,206);assert.ok(result.bookings.some(b=>b.id==='other'));assert.ok(result.bookings.every(b=>b.id!=='different'&&!Object.hasOwn(b,'instructorName')&&!Object.hasOwn(b,'topic')));
    sql.exec("UPDATE users SET active=0 WHERE id='t1'");assert.equal((await listPersonalCoachingCalendar(db,{id:'t1'},'2027-01','instructor')).bookings.length,0);sql.exec("UPDATE users SET active=1,role='student' WHERE id='t1'");assert.equal((await listPersonalCoachingCalendar(db,{id:'t1'},'2027-01','instructor')).bookings.length,0);
    for(let n=0;n<800;n++)insert.run('extra'+n,'s1','t2',start+300000+n,'reserved','不應洩漏');result=await listPersonalCoachingCalendar(db,{id:'s1'},'2027-01','student');assert.equal(result.bookings.length,1000);assert.equal(result.hasMore,true);await assert.rejects(listPersonalCoachingCalendar(db,{id:'s1'},'2027-13','student'));await assert.rejects(listPersonalCoachingCalendar(db,{id:'s1'},'2027-01','admin'));
  }finally{sql.close()}
});
