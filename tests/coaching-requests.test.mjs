import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createCoachingRequest,listCoachingRequests,listCoachingRequestPage,listCoachingRequestsByTime} from '../server/coaching-requests.mjs';

test('時間意願保存多個選項，不建立預約或保留堂數，且只列出自己的資料',async()=>{
  const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
  sql.exec('CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,active INTEGER); CREATE TABLE coaching_bookings(id TEXT PRIMARY KEY,instructor_id TEXT,starts_at INTEGER,status TEXT); CREATE TABLE coaching_credit_ledger(id TEXT PRIMARY KEY);');
  sql.exec(readFileSync(new URL('../migrations/0018_coaching_requests.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0019_coaching_request_assignment.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0026_coaching_assignment_revision.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0027_coaching_request_idempotency.sql',import.meta.url),'utf8'));
  sql.exec("INSERT INTO users VALUES('a','學員甲',1),('b','學員乙',1)");
  const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const s of statements){sql.prepare(s.query).run(...s.values);out.push({results:[]})}sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
  const prepare=db.prepare;db.prepare=query=>{const statement=prepare(query);statement.query=query;return statement};
  const key=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const input={clientRequestId:key(1),topic:'合成測試課程',preferences:[{day:'2030-01-01',period:'morning'},{day:'2030-01-02',period:'evening'}]};
  const first=await createCoachingRequest(db,{id:'a'},input,Date.UTC(2029,0,1));
  let hideFirstLookup=true;const racingDb={prepare(query){const statement=db.prepare(query);if(query.startsWith('SELECT k.request_id')){const original=statement.first;statement.first=async function(){if(hideFirstLookup){hideFirstLookup=false;return null}return original.call(this)}}return statement},batch:stmts=>db.batch(stmts)};
  const raced=await createCoachingRequest(racingDb,{id:'a'},input,Date.UTC(2029,0,1));assert.equal(raced.id,first.id);assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_requests').get().n,1);
  const retry=await createCoachingRequest(db,{id:'a'},{...input,preferences:[...input.preferences].reverse()},Date.parse('2030-01-02T10:00:00+08:00'));assert.equal(retry.id,first.id);
  await assert.rejects(createCoachingRequest(db,{id:'a'},{...input,topic:'不同內容'},Date.UTC(2029,0,1)),e=>e.status===409);
  await createCoachingRequest(db,{id:'b'},{clientRequestId:key(1),preferences:input.preferences},Date.UTC(2029,0,1));
  await createCoachingRequest(db,{id:'b'},{...input,clientRequestId:key(2),topic:'好'},Date.UTC(2029,0,1));
  assert.equal((await listCoachingRequests(db,'a')).requests[0].preferences.length,2);
  assert.equal(Object.hasOwn((await listCoachingRequests(db,'a')).requests[0],'assignmentRevision'),false);
  assert.equal((await listCoachingRequests(db)).requests[0].assignmentRevision,null);
  assert.equal((await listCoachingRequests(db,'b')).requests.length,2);
  assert.equal((await listCoachingRequests(db,'a')).requests.length,1);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM coaching_bookings').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM coaching_credit_ledger').get().n,0);
  await assert.rejects(createCoachingRequest(db,{id:'a'},{...input,clientRequestId:key(3),preferences:[input.preferences[0],input.preferences[0]]},Date.UTC(2029,0,1)));
  await assert.rejects(createCoachingRequest(db,{id:'a'},{clientRequestId:key(4),preferences:[{day:'2030-01-01',period:'morning'}]},Date.parse('2030-01-01T10:00:00+08:00')));
  await assert.rejects(createCoachingRequest(db,{id:'a'},{clientRequestId:key(5),preferences:[{day:'2030-01-02',period:'evening'}]},Date.parse('2030-01-01T10:00:00+08:00')));
  await assert.rejects(createCoachingRequest(db,{id:'a'},{preferences:input.preferences},Date.UTC(2029,0,1)));
  await createCoachingRequest(db,{id:'a'},{clientRequestId:key(6),preferences:[{day:'2030-01-03',period:'morning'}]},Date.parse('2030-01-01T10:00:00+08:00'));
  const before=sql.prepare('SELECT COUNT(*) n FROM coaching_requests').get().n;sql.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON coaching_request_idempotency BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
  await assert.rejects(createCoachingRequest(db,{id:'a'},{...input,clientRequestId:key(7)},Date.UTC(2029,0,1)),/synthetic failure/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_requests').get().n,before);
  const insertRequest=sql.prepare("INSERT INTO coaching_requests(id,user_id,topic,status,created_at,updated_at) VALUES(?,'a','','pending',?,?)"),insertPreference=sql.prepare('INSERT INTO coaching_request_preferences(request_id,day,period) VALUES(?,?,?)');
  for(let n=0;n<51;n++){const id='bulk-'+String(n).padStart(2,'0');insertRequest.run(id,10000+n,10000+n);for(let i=0;i<60;i++)insertPreference.run(id,new Date(Date.UTC(2031,0,1+i)).toISOString().slice(0,10),'morning')}
  // A newer one-option request shifts the 3000-row boundary into a 60-option request.
  insertRequest.run('newest',20000,20000);insertPreference.run('newest','2031-01-01','morning');
  const limited=await listCoachingRequests(db,'a');assert.equal(limited.hasMore,true);assert.ok(limited.requests.some(r=>r.id==='newest'));assert.ok(limited.requests.filter(r=>r.id.startsWith('bulk-')).every(r=>r.preferences.length===60));assert.equal(limited.requests.some(r=>r.id==='bulk-01'),false);
  assert.equal((await listCoachingRequests(db,'b')).hasMore,false);assert.equal((await listCoachingRequests(db)).hasMore,true);
  sql.exec("UPDATE coaching_requests SET created_at=12345 WHERE id LIKE 'bulk-%'");
  const seen=[],params=new URLSearchParams();let page;
  do{page=await listCoachingRequestPage(db,'a',params);assert.ok(page.requests.length<=25);for(const item of page.requests){assert.ok(!seen.includes(item.id));seen.push(item.id);if(item.id.startsWith('bulk-'))assert.equal(item.preferences.length,60);assert.equal(Object.hasOwn(item,'assignmentRevision'),false)}if(page.nextCursor){params.set('afterTime',String(page.nextCursor.afterTime));params.set('afterId',page.nextCursor.afterId)}}while(page.hasMore);
  assert.equal(seen.length,54);assert.equal(seen.filter(id=>id.startsWith('bulk-')).length,51);assert.equal(page.nextCursor,null);
  const otherPage=await listCoachingRequestPage(db,'b',new URLSearchParams());assert.equal(otherPage.requests.length,2);assert.ok(otherPage.requests.every(r=>!seen.includes(r.id)));
  const adminPage=await listCoachingRequestPage(db,null,new URLSearchParams());assert.equal(Object.hasOwn(adminPage.requests[0],'assignmentRevision'),true);
  for(const invalid of ['afterTime=1','afterId=x','afterTime=-1&afterId=x','afterTime=1&afterId=x&afterId=y','afterTime=9007199254740992&afterId=x'])await assert.rejects(listCoachingRequestPage(db,'a',new URLSearchParams(invalid)));
  for(const [id,period] of [['time-evening','evening'],['time-morning','morning'],['time-afternoon','afternoon']]){insertRequest.run(id,30000,30000);insertPreference.run(id,'2028-01-01',period)}
  const ordered=[];let number=1,result;do{result=await listCoachingRequestsByTime(db,'a',new URLSearchParams({page:String(number)}));assert.equal(result.page,number);assert.ok(result.requests.length<=10);ordered.push(...result.requests);number++}while(result.hasMore);
  assert.equal(ordered.length,57);assert.deepEqual(ordered.slice(0,3).map(r=>r.id),['time-morning','time-afternoon','time-evening']);assert.equal(new Set(ordered.map(r=>r.id)).size,57);const keys=ordered.map(r=>r.preferences[0].day+({morning:'0',afternoon:'1',evening:'2'}[r.preferences[0].period]));assert.deepEqual(keys,[...keys].sort());
  assert.equal((await listCoachingRequestsByTime(db,'b',new URLSearchParams())).requests.length,2);for(const invalid of ['page=0','page=-1','page=1.5','page=1&page=2','page=1000000'])await assert.rejects(listCoachingRequestsByTime(db,'a',new URLSearchParams(invalid)));
  sql.close();
});
