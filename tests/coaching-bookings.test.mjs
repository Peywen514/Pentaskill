import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reserveCoaching,cancelCoaching} from '../server/coaching-bookings.mjs';
import {getOwnCoachingCredits} from '../server/coaching-credits.mjs';

test('預約保留、時段競爭、跨帳號取消與 48 小時釋放',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY, role TEXT, active INTEGER); INSERT INTO users VALUES ('student','student',1),('other','student',1),('teacher','instructor',1)");
    for(const file of ['0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
    const db={prepare(query){return {values:[],bind(...values){this.values=values;return this},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(statements){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.all());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};
    const grant=sql.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES(?,?,'grant',1,?,'測試',0)");
    grant.run('g1','student','order1');grant.run('g2','other','order2');
    const now=1800000000000,startsAt=Math.ceil((now+80*3600000)/3600000)*3600000;
    const input={instructorId:'teacher',startsAt,topic:'合成測試課程'};
    const booking=await reserveCoaching(db,{id:'student'},input,now);
    await assert.rejects(reserveCoaching(db,{id:'student'},{...input,startsAt:startsAt+3600000},now),e=>e.status===409);
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM coaching_bookings WHERE user_id='student'").get().n,1);
    await assert.rejects(reserveCoaching(db,{id:'other'},input,now),e=>e.status===409);
    await assert.rejects(cancelCoaching(db,{id:'other'},booking.id,now),e=>e.status===409);
    await assert.rejects(cancelCoaching(db,{id:'student'},booking.id,startsAt-47*3600000),e=>e.status===409);
    assert.deepEqual([(await getOwnCoachingCredits(db,{id:'student'})).available,(await getOwnCoachingCredits(db,{id:'student'})).reserved],[0,1]);
    await cancelCoaching(db,{id:'student'},booking.id,now);
    await assert.rejects(cancelCoaching(db,{id:'student'},booking.id,now),e=>e.status===409);
    assert.deepEqual([(await getOwnCoachingCredits(db,{id:'student'})).available,(await getOwnCoachingCredits(db,{id:'student'})).reserved],[1,0]);
    await reserveCoaching(db,{id:'other'},input,now);
  }finally{sql.close()}
});
