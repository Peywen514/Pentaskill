import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createCoachingRequest,listCoachingRequests} from '../server/coaching-requests.mjs';

test('時間意願保存多個選項，不建立預約或保留堂數，且只列出自己的資料',async()=>{
  const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
  sql.exec('CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,active INTEGER); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,instructor_id TEXT,starts_at INTEGER,status TEXT); CREATE TABLE coaching_credit_ledger(id TEXT PRIMARY KEY);');
  sql.exec(readFileSync(new URL('../migrations/0018_coaching_requests.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0019_coaching_request_assignment.sql',import.meta.url),'utf8'));
  sql.exec("INSERT INTO users VALUES('a','學員甲',1),('b','學員乙',1)");
  const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const s of statements){sql.prepare(s.query).run(...s.values);out.push({results:[]})}sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
  const prepare=db.prepare;db.prepare=query=>{const statement=prepare(query);statement.query=query;return statement};
  const input={topic:'合成測試課程',preferences:[{day:'2030-01-01',period:'morning'},{day:'2030-01-02',period:'evening'}]};
  await createCoachingRequest(db,{id:'a'},input,Date.UTC(2029,0,1));
  await createCoachingRequest(db,{id:'b'},{preferences:input.preferences},Date.UTC(2029,0,1));
  await createCoachingRequest(db,{id:'b'},{...input,topic:'好'},Date.UTC(2029,0,1));
  assert.equal((await listCoachingRequests(db,'a')).requests[0].preferences.length,2);
  assert.equal((await listCoachingRequests(db,'b')).requests.length,2);
  assert.equal((await listCoachingRequests(db,'a')).requests.length,1);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM coaching_bookings').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM coaching_credit_ledger').get().n,0);
  await assert.rejects(createCoachingRequest(db,{id:'a'},{...input,preferences:[input.preferences[0],input.preferences[0]]},Date.UTC(2029,0,1)));
  await assert.rejects(createCoachingRequest(db,{id:'a'},{preferences:[{day:'2030-01-01',period:'morning'}]},Date.parse('2030-01-01T10:00:00+08:00')));
  await assert.rejects(createCoachingRequest(db,{id:'a'},{preferences:[{day:'2030-01-02',period:'evening'}]},Date.parse('2030-01-01T10:00:00+08:00')));
  await createCoachingRequest(db,{id:'a'},{preferences:[{day:'2030-01-03',period:'morning'}]},Date.parse('2030-01-01T10:00:00+08:00'));
  sql.close();
});
