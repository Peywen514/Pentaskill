import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {coachingExpiry} from '../server/coaching-credits.mjs';

test('六個月以台北日曆計算，月底使用目標月份最後一天',()=>{
  assert.equal(new Date(coachingExpiry(Date.parse('2024-08-31T10:30:00+08:00'))).toISOString(),'2025-02-28T02:30:00.000Z');
  assert.equal(new Date(coachingExpiry(Date.parse('2023-08-31T10:30:00+08:00'))).toISOString(),'2024-02-29T02:30:00.000Z');
});

test('預約使用最早到期的有效批次，過期堂數與他人堂數不可使用',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b'),('teacher')");
    for(const f of ['0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    const entry=db.prepare('INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES(?,?,?,?,?,?,?)');
    entry.run('g1','a','grant',1,'o1','測試',1);entry.run('g2','a','grant',1,'o2','測試',1);entry.run('g3','b','grant',1,'o3','測試',1);
    db.exec("INSERT INTO coaching_credit_lots VALUES('g1',100),('g2',200),('g3',300)");
    const booking=db.prepare("INSERT INTO coaching_bookings VALUES(?,?,?,?,'合成測試','reserved',1,1)");
    booking.run('b1','a','teacher',50);entry.run('r1','a','reserve',1,'b1','預約',2);
    assert.equal(db.prepare("SELECT grant_id FROM coaching_credit_allocations WHERE booking_id='b1'").get().grant_id,'g1');
    booking.run('b2','a','teacher',150);entry.run('r2','a','reserve',1,'b2','預約',2);
    assert.equal(db.prepare("SELECT grant_id FROM coaching_credit_allocations WHERE booking_id='b2'").get().grant_id,'g2');
    entry.run('release','a','release',1,'b1','取消',3);
    booking.run('b3','a','teacher',200);
    assert.throws(()=>entry.run('r3','a','reserve',1,'b3','預約',3),/no valid credit/);
    assert.throws(()=>db.exec("UPDATE coaching_credit_lots SET expires_at=999 WHERE grant_id='g1'"));
  }finally{db.close()}
});
