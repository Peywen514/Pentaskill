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
    db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('a'),('b')");
    db.exec(readFileSync(new URL('../migrations/0009_coaching_credit_ledger.sql',import.meta.url),'utf8'));
    const insert=db.prepare('INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES(?,?,?,?,?,?,?)');
    for(const row of [['1','a','grant',5,'order','購買',1],['2','a','reserve',1,'booking','預約',2],['3','a','consume',1,'booking','完成',3],['4','a','reserve',1,'booking2','預約',4],['5','b','grant',9,'other','購買',5]])insert.run(...row);
    const adapter={prepare(sql){return {bind(...args){return {async all(){return {results:db.prepare(sql).all(...args)}}}}}}};
    const result=await getOwnCoachingCredits(adapter,{id:'a'});
    assert.deepEqual([result.available,result.reserved,result.used],[3,1,1]);assert.equal(result.records.length,4);
    const request=new Request('https://site.example/api/coaching-credits');
    assert.equal((await workerApi(request,{db:adapter,requireRole:async()=>{throw Object.assign(new Error(),{status:401})}},{COACHING_CREDITS_ENABLED:'false'})).status,503);
    const response=await workerApi(request,{db:adapter,requireRole:async()=>({id:'a'})},{COACHING_CREDITS_ENABLED:'true'});
    assert.deepEqual(await response.json(),result);
  }finally{db.close()}
});
