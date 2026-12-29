// Rehearse the 0008 -> 0027 migration locally using synthetic data only.
// This does not read a Wrangler config, connect to Cloudflare, or copy remote data.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {migrationStatements} from './d1-migration-statements.mjs';

const dir=new URL('../migrations/',import.meta.url),names=readdirSync(dir).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort(),baseline=names.filter(name=>Number(name.slice(0,4))<=8),pending=names.filter(name=>Number(name.slice(0,4))>8);
assert.equal(baseline.length,9);assert.equal(pending.length,19);assert.equal(pending[0],'0009_coaching_credit_ledger.sql');assert.equal(pending.at(-1),'0027_coaching_request_idempotency.sql');
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',compatibilityDate:'2026-10-23',d1Databases:['DB']}));
try{
  const db=await mf.getD1Database('DB'),apply=async name=>{const source=readFileSync(new URL(name,dir),'utf8');await db.batch(migrationStatements(source).map(sql=>db.prepare(sql)))};
  for(const name of baseline)await apply(name);
  for(const [id,role] of [['synthetic-admin','admin'],['synthetic-student','student']])await db.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES(?,?,?,?,?,1,?)').bind(id,id+'@example.test',id,'synthetic',role,1).run();
  await db.prepare("INSERT INTO coaching_quotes(id,user_id,course_id,course_title,description,amount,credits,expires_at,created_by,created_at) VALUES('synthetic-quote','synthetic-student','ai-starter','Synthetic course','Synthetic quote',100,1,2000000000000,'synthetic-admin',1)").run();
  await db.prepare("INSERT INTO finance_records(id,month,kind,income_type,amount,note,created_by,created_at) VALUES('synthetic-income','2026-12','income','other',100,'synthetic','synthetic-admin',1)").run();
  await db.prepare("INSERT INTO payment_orders(merchant_trade_no,user_id,course_id,course_title,amount,status,created_at) VALUES('synthetic-order','synthetic-student','ai-starter','Synthetic course',100,'pending',1)").run();
  const quoted=name=>'"'+name.replaceAll('"','""')+'"',tables=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all()).results.map(row=>row.name),before=new Map();
  async function rows(name,columns){const query='SELECT '+columns.map(quoted).join(',')+' FROM '+quoted(name),data=(await db.prepare(query).all()).results;return data.map(row=>JSON.stringify(row)).sort()}
  for(const name of tables){const columns=(await db.prepare('PRAGMA table_info('+quoted(name)+')').all()).results.map(row=>row.name);before.set(name,{columns,rows:await rows(name,columns)})}
  for(const name of pending)await apply(name);
  for(const [name,snapshot] of before)assert.deepEqual(await rows(name,snapshot.columns),snapshot.rows,`Existing synthetic rows changed in ${name}`);
  const added=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('coaching_requests','coaching_bookings','coaching_credit_ledger','coaching_notifications','coaching_email_outbox') ORDER BY name").all()).results;assert.equal(added.length,5);
  console.log(`本機 D1 模擬器：${baseline.length} 個既有遷移後加入合成資料，續套 ${pending.length} 個遷移；${tables.length} 張既有表的原欄位資料均保留。非遠端資料或雲端驗收。`);
}finally{await mf.dispose()}
