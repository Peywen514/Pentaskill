import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {listOwnCoachingBookingPage} from '../server/coaching-bookings.mjs';

test('學員預約依時間每頁十筆、跨帳號隔離並保留所有狀態',async()=>{
  const sql=new DatabaseSync(':memory:');try{
    sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES('a','學員甲',1),('b','學員乙',1),('t','合成講師',1); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,user_id TEXT,instructor_id TEXT,starts_at INTEGER,topic TEXT,status TEXT); CREATE TABLE coaching_booking_end_times(booking_id TEXT,ends_at INTEGER); CREATE TABLE coaching_requests(booking_id TEXT)");
    const db={prepare(query){return {bind(...args){this.args=args;return this},async all(){return {results:sql.prepare(query).all(...this.args)}}}}},insert=sql.prepare("INSERT INTO coaching_bookings VALUES(?,?,'t',?,'合成',?)");
    let result=await listOwnCoachingBookingPage(db,{id:'a'},new URLSearchParams());assert.equal(result.total,0);assert.deepEqual(result.bookings,[]);
    for(let n=0;n<215;n++)insert.run('a'+String(n).padStart(3,'0'),'a',1000+Math.floor(n/2),n===1?'cancelled':n===2?'completed':'reserved');insert.run('other','b',1001,'reserved');sql.exec("INSERT INTO coaching_booking_end_times VALUES('a000',9000)");
    const seen=[];for(let page=1;page<=22;page++){result=await listOwnCoachingBookingPage(db,{id:'a'},new URLSearchParams({page:String(page)}));assert.equal(result.total,215);assert.ok(result.bookings.length<=10);seen.push(...result.bookings.map(b=>b.id))}assert.equal(new Set(seen).size,215);assert.equal(seen[0],'a000');assert.equal(seen.at(-1),'a214');assert.ok(!seen.includes('other'));
    sql.exec("INSERT INTO coaching_requests VALUES('a001')");result=await listOwnCoachingBookingPage(db,{id:'a'},new URLSearchParams('page=1'));assert.equal(result.bookings[0].endsAt,9000);assert.equal(result.bookings[1].status,'cancelled');assert.equal(result.bookings[1].requiresEndTime,true);assert.equal(result.bookings[0].requiresEndTime,false);assert.equal(result.bookings[2].status,'completed');assert.equal(result.bookings[0].instructorName,'合成講師');assert.equal(Object.hasOwn(result.bookings[0],'userId'),false);
    insert.run('earlier','a',0,'reserved');result=await listOwnCoachingBookingPage(db,{id:'a'},new URLSearchParams('page=1&focus=a009'));assert.equal(result.page,2);assert.ok(result.bookings.some(b=>b.id==='a009'));result=await listOwnCoachingBookingPage(db,{id:'a'},new URLSearchParams('page=1&focus=other'));assert.equal(result.page,1);assert.ok(result.bookings.every(b=>b.id!=='other'));
    sql.exec("UPDATE users SET active=0 WHERE id='a'");assert.equal((await listOwnCoachingBookingPage(db,{id:'a'},new URLSearchParams())).total,0);for(const q of ['page=0','page=1&page=2','focus=bad%20id'])await assert.rejects(listOwnCoachingBookingPage(db,{id:'b'},new URLSearchParams(q)));
  }finally{sql.close()}
});
