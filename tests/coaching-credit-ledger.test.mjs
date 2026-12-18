import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {getOwnCoachingCredits} from '../server/coaching-credits.mjs';
import {workerApi} from '../server/worker.mjs';

test('個教帳本防止超額預約、重複結算與改寫歷史',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES (\'a\'),(\'b\')');
    db.exec(readFileSync(new URL('../migrations/0009_coaching_credit_ledger.sql',import.meta.url),'utf8'));
    const add=db.prepare('INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES(?,?,?,?,?,?,?)');
    const entry=(id,user,kind,n,ref)=>add.run(id,user,kind,n,ref,'合成測試',1);
    assert.throws(()=>entry('r0','a','reserve',1,'booking0'));
    entry('g','a','grant',2,'order1');entry('r','a','reserve',1,'booking1');
    assert.throws(()=>entry('wrong','b','consume',1,'booking1'));
    entry('c','a','consume',1,'booking1');
    assert.throws(()=>entry('l','a','release',1,'booking1'));
    entry('r2','a','reserve',1,'booking2');
    assert.throws(()=>entry('r3','a','reserve',1,'booking3'));
    entry('f','a','refund',1,'booking1');
    assert.throws(()=>entry('f2','a','refund',1,'booking1'));
    entry('r3','a','reserve',1,'booking3');entry('l2','a','release',1,'booking2');
    assert.throws(()=>db.exec("UPDATE coaching_credit_ledger SET quantity=10 WHERE id='g'"));
    assert.throws(()=>db.exec("DELETE FROM coaching_credit_ledger WHERE id='g'"));
  } finally {db.close()}
});

test('個教額度僅依登入者查詢並計算可用、保留及已使用',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('a'),('b'),('teacher')");
    for(const f of ['0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    const insert=db.prepare('INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES(?,?,?,?,?,?,?)');
    insert.run('1','a','grant',5,'order','購買',1);insert.run('5','b','grant',9,'other','購買',1);
    db.exec("INSERT INTO coaching_credit_lots VALUES ('1',2000000000000),('5',2000000000000); INSERT INTO coaching_bookings VALUES ('booking','a','teacher',100,'合成測試','reserved',1,1),('booking2','a','teacher',200,'合成測試','reserved',1,1)");
    for(const row of [['2','a','reserve',1,'booking','預約',2],['3','a','consume',1,'booking','完成',3],['4','a','reserve',1,'booking2','預約',4]])insert.run(...row);
    const adapter={prepare(sql){return {bind(...args){return {async all(){return {results:db.prepare(sql).all(...args)}}}}}}};
    const result=await getOwnCoachingCredits(adapter,{id:'a'});
    assert.deepEqual([result.available,result.reserved,result.used],[3,1,1]);assert.equal(result.records.length,4);
    const expired=await getOwnCoachingCredits(adapter,{id:'a'},2000000000000);assert.deepEqual([expired.available,expired.expired,expired.reserved,expired.used],[0,3,1,1]);
    const request=new Request('https://site.example/api/coaching-credits');
    assert.equal((await workerApi(request,{db:adapter,requireRole:async()=>{throw Object.assign(new Error(),{status:401})}},{COACHING_CREDITS_ENABLED:'false'})).status,503);
    const response=await workerApi(request,{db:adapter,requireRole:async()=>({id:'a'})},{COACHING_CREDITS_ENABLED:'true'});
    assert.deepEqual(await response.json(),result);
  }finally{db.close()}
});

test('到期提醒涵蓋未使用及已保留堂數，不含已使用及已到期批次',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('teacher')");
    for(const f of ['0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    const now=Date.parse('2026-01-31T12:00:00+08:00'),deadline=Date.parse('2026-02-28T12:00:00+08:00');
    const insert=db.prepare('INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES(?,?,?,?,?,?,?)');
    insert.run('soon','a','grant',3,'o1','測試',now-1000);insert.run('later','a','grant',4,'o2','測試',now-1000);insert.run('old','a','grant',2,'o3','測試',now-1000);
    db.prepare('INSERT INTO coaching_credit_lots VALUES(?,?)').run('soon',deadline);
    db.prepare('INSERT INTO coaching_credit_lots VALUES(?,?)').run('later',deadline+1);
    db.prepare('INSERT INTO coaching_credit_lots VALUES(?,?)').run('old',now);
    const booking=db.prepare("INSERT INTO coaching_bookings VALUES(?,?,?,?,'合成測試','reserved',?,?)");
    booking.run('b1','a','teacher',now+3600000,now,now);booking.run('b2','a','teacher',now+7200000,now,now);
    insert.run('r1','a','reserve',1,'b1','預約',now);insert.run('r2','a','reserve',1,'b2','預約',now);insert.run('c1','a','consume',1,'b1','完成',now);
    const adapter={prepare(sql){return {bind(...args){return {async all(){return {results:db.prepare(sql).all(...args)}}}}}}};
    const r=await getOwnCoachingCredits(adapter,{id:'a'},now);
    assert.deepEqual([r.available,r.reserved,r.used,r.remaining,r.expiringSoon,r.expired],[5,1,1,6,2,2]);
  }finally{db.close()}
});
