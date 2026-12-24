import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {listAdminCoachingBookingPage} from '../server/coaching-bookings.mjs';

test('管理預約每頁五筆，已完成獨立備查且超過 200 筆不遺漏',async()=>{
  const sql=new DatabaseSync(':memory:');try{
    sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT); INSERT INTO users VALUES('s','合成學員'),('t','合成講師'); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,user_id TEXT,instructor_id TEXT,starts_at INTEGER,topic TEXT,status TEXT); CREATE TABLE coaching_credit_ledger(reference_id TEXT,kind TEXT); CREATE TABLE coaching_booking_end_times(booking_id TEXT,ends_at INTEGER); CREATE TABLE coaching_requests(booking_id TEXT)");
    const db={prepare(query){return {bind(...args){this.args=args;return this},async all(){return {results:sql.prepare(query).all(...this.args)}}}}},insert=sql.prepare("INSERT INTO coaching_bookings VALUES(?,'s','t',?,'合成','reserved')");
    let result=await listAdminCoachingBookingPage(db,new URLSearchParams(),true);assert.equal(result.total,0);assert.deepEqual(result.bookings,[]);assert.equal(result.page,1);
    for(let n=0;n<205;n++)insert.run('b'+String(n).padStart(3,'0'),1000+Math.floor(n/2));sql.exec("INSERT INTO coaching_booking_end_times VALUES('b000',9000); INSERT INTO coaching_requests VALUES('b000')");
    const seen=[];for(let page=1;page<=41;page++){result=await listAdminCoachingBookingPage(db,new URLSearchParams({page:String(page)}),true);assert.equal(result.page,page);assert.equal(result.total,205);assert.equal(result.bookings.length,5);seen.push(...result.bookings.map(b=>b.id))}assert.equal(new Set(seen).size,205);assert.equal(seen.at(-1),'b000');assert.equal(result.bookings.at(-1).endsAt,9000);assert.equal(result.bookings.at(-1).requiresEndTime,true);
    insert.run('newest',999999);result=await listAdminCoachingBookingPage(db,new URLSearchParams({page:'41',focus:'b000'}),true);assert.equal(result.page,42);assert.equal(result.total,206);assert.equal(result.bookings[0].id,'b000');result=await listAdminCoachingBookingPage(db,new URLSearchParams({page:'999'}),true);assert.equal(result.page,42);assert.equal(result.bookings[0].id,'b000');
    sql.exec("UPDATE coaching_bookings SET status='completed' WHERE id='b000'; UPDATE coaching_bookings SET status='cancelled' WHERE id='b001'");result=await listAdminCoachingBookingPage(db,new URLSearchParams({page:'999'}),true);assert.equal(result.total,205);assert.ok(result.bookings.some(b=>b.id==='b001'&&b.status==='cancelled'));assert.ok(result.bookings.every(b=>b.status!=='completed'));const archive=await listAdminCoachingBookingPage(db,new URLSearchParams('view=completed'),true);assert.equal(archive.total,1);assert.equal(archive.bookings[0].id,'b000');assert.equal(archive.bookings[0].endsAt,9000);
    for(const value of ['page=0','page=-1','page=1&page=2','focus=bad%20id','view=unknown','view=current&view=completed'])await assert.rejects(listAdminCoachingBookingPage(db,new URLSearchParams(value),true));
    sql.exec('DROP TABLE coaching_requests; DROP TABLE coaching_booking_end_times');result=await listAdminCoachingBookingPage(db,new URLSearchParams(),false);assert.equal(result.bookings[0].id,'newest');assert.equal(result.bookings[0].requiresEndTime,false);
  }finally{sql.close()}
});
