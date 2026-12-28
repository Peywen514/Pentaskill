import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {listAdminCoachingCalendar} from '../server/coaching-bookings.mjs';

test('管理行事曆按台北月份查詢，排除取消並明示超過上限',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT); INSERT INTO users VALUES('s','合成學員'),('t','合成講師'); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,user_id TEXT,instructor_id TEXT,starts_at INTEGER,status TEXT); CREATE TABLE coaching_booking_end_times(booking_id TEXT PRIMARY KEY,ends_at INTEGER); CREATE TABLE coaching_requests(booking_id TEXT)");
    const insert=sql.prepare("INSERT INTO coaching_bookings VALUES(?,'s','t',?,?)"),db={prepare(query){return {bind(...args){this.args=args;return this},async all(){return {results:sql.prepare(query).all(...this.args)}}}}};
    const start=Date.parse('2027-01-01T00:00:00+08:00'),end=Date.parse('2027-02-01T00:00:00+08:00');insert.run('before',start-1,'reserved');insert.run('at-start',start,'reserved');insert.run('completed',start+1000,'completed');insert.run('cancelled',start+2000,'cancelled');insert.run('at-end',end,'reserved');sql.prepare("INSERT INTO coaching_booking_end_times VALUES('at-start',?)").run(start+7200000);
    sql.exec("INSERT INTO coaching_requests VALUES('completed')");let result=await listAdminCoachingCalendar(db,'2027-01');assert.equal(result.bookings.length,2);assert.equal(result.bookings[0].id,'at-start');assert.equal(result.bookings[0].endsAt,start+7200000);assert.equal(result.bookings[1].id,'completed');assert.equal(result.bookings[1].requiresEndTime,true);assert.equal(result.hasMore,false);
    for(let n=0;n<1000;n++)insert.run('bulk-'+String(n).padStart(4,'0'),start+3000+n,'reserved');result=await listAdminCoachingCalendar(db,'2027-01');assert.equal(result.bookings.length,1000);assert.equal(result.hasMore,true);assert.ok(result.bookings.every(b=>b.startsAt>=start&&b.startsAt<end&&b.status!=='cancelled'));
    for(const month of ['2027-00','2027-13','2027-1','1969-12','not-a-month'])await assert.rejects(listAdminCoachingCalendar(db,month));
  }finally{sql.close()}
});
