// Isolated local-only shared in-memory database. Never use for real accounts.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {D1AuthStore} from '../server/d1-store.mjs';
import {workerApi} from '../server/worker.mjs';
import {isolatedAdmin} from '../server/admin-isolated.mjs';
import {previewAdmin} from '../server/cloud-preview-admin.mjs';
import {coachingExpiry} from '../server/coaching-credits.mjs';
import {assignCoachingRequest,confirmCoachingRequest} from '../server/coaching-requests.mjs';
import {completeCoaching} from '../server/coaching-bookings.mjs';

const sitePort=Number(process.argv[2]??4193),adminPort=Number(process.argv[3]??4194),siteOrigin=`http://127.0.0.1:${sitePort}`,adminOrigin=`http://127.0.0.1:${adminPort}`;
const coachingPreview=process.argv[4]==='coaching';
if(![sitePort,adminPort].every(port=>Number.isInteger(port)&&port>=1024&&port<=65535&&port!==4175)||sitePort===adminPort)throw Error('Invalid preview ports');
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
for(const name of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0004_ecpay_orders.sql','0005_course_favorites.sql','0006_course_videos.sql','0007_finance.sql','0008_coaching_quotes.sql','0009_coaching_credit_ledger.sql','0010_purchase_terms.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql','0013_quote_test_orders.sql','0014_cloud_cart.sql','0015_coaching_slots.sql','0016_coaching_notifications.sql','0017_coaching_email_outbox.sql','0018_coaching_requests.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)').run('preview-admin','admin@example.test','測試管理員','unusable','admin',1,Date.now());
const db={prepare(sql){return {values:[],bind(...values){this.values=values;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}},async run(){const result=sqlite.prepare(sql).run(...this.values);return {success:true,meta:{changes:result.changes}}}}},async batch(statements){sqlite.exec('BEGIN');try{const out=[];for(const statement of statements)out.push(await statement.all());sqlite.exec('COMMIT');return out}catch(error){sqlite.exec('ROLLBACK');throw error}}};
const store=new D1AuthStore(db),siteEnv={DB:db,CLOUD_PREVIEW:'true',CLOUD_CART_ENABLED:'true',COACHING_QUOTES_ENABLED:'true',COACHING_CREDITS_ENABLED:'true',...(coachingPreview?{COACHING_BOOKINGS_ENABLED:'true'}:{})},adminEnv={DB:db,ADMIN_EMAIL:'admin@example.test',ADMIN_ACCESS_AUD:'local-test',ADMIN_ORIGIN:adminOrigin,COACHING_QUOTES_ENABLED:'true',QUOTE_SITE_ORIGIN:siteOrigin,...(coachingPreview?{CLOUD_PREVIEW:'true',COACHING_BOOKINGS_ENABLED:'true'}:{})},ctx={access:{aud:'local-test',getIdentity:async()=>({email:'admin@example.test'})}};
sqlite.exec(readFileSync(new URL('../migrations/0019_coaching_request_assignment.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0020_coaching_assignment_confirmed.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0021_coaching_explicit_credit_lot.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0022_coaching_instructor_changes.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0023_instructor_change_times.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0024_instructor_change_email_outbox.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0025_instructor_change_notice_read.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0026_coaching_assignment_revision.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0027_coaching_request_idempotency.sql',import.meta.url),'utf8'));
if(coachingPreview){siteEnv.COACHING_INSTRUCTOR_CHANGE_ENABLED='true';adminEnv.COACHING_INSTRUCTOR_CHANGE_ENABLED='true'}
if(coachingPreview){siteEnv.COACHING_REQUESTS_ENABLED='true';adminEnv.COACHING_REQUESTS_ENABLED='true'}
if(coachingPreview){
  const now=Date.now(),teacher=await store.createUser({email:'teacher@example.test',name:'示範講師',password:'synthetic-only-123'},'instructor'),student=await store.createUser({email:'student@example.test',name:'合成學員',password:'synthetic-only-123'});
  await store.createUser({email:'teacher2@example.test',name:'第二位示範講師',password:'synthetic-only-123'},'instructor');
  const bookingDemo=process.argv[7]==='booking-demo',longBookingDemo=process.argv[8]==='student-booking-pages-demo',grantTime=bookingDemo?now-10*86400000:now;
  if(longBookingDemo&&(!bookingDemo||process.argv[6]!=='page-demo'))throw Error('Student booking pages demo requires booking-demo and page-demo');
  sqlite.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) VALUES('preview-grant',?,'grant',?,'preview-order','合成示範堂數',?)").run(student.id,longBookingDemo?20:bookingDemo?12:3,grantTime);
  sqlite.prepare("INSERT INTO coaching_credit_lots(grant_id,expires_at) VALUES('preview-grant',?)").run(coachingExpiry(grantTime));
  const slot=sqlite.prepare('INSERT INTO coaching_slots VALUES(?,?,1,?,?)'),first=Math.ceil((now+96*3600000)/3600000)*3600000;
  slot.run(teacher.id,first,'preview-admin',now);slot.run(teacher.id,first+3600000,'preview-admin',now);
  if(process.argv[5]==='course-demo'){
    const day=new Date(now+8*3600000+5*86400000).toISOString().slice(0,10),expires=coachingExpiry(now);
    sqlite.prepare("UPDATE courses SET data=json_set(data,'$.instructorUserId',?) WHERE id='ai-starter'").run(teacher.id);
    sqlite.prepare("INSERT INTO coaching_quotes VALUES('synthetic-quote',?,'ai-starter','合成錄播課程','合成測試',100,1,?,'preview-admin',?,NULL)").run(student.id,now+86400000,now);
    sqlite.prepare("INSERT INTO quote_test_orders VALUES('synthetic-order','synthetic-quote',?,'ai-starter','合成錄播課程',1,100,'synthetic',?,'paid',?,'synthetic-trade')").run(student.id,now,now);
    sqlite.prepare("INSERT INTO quote_test_course_entitlements VALUES('synthetic-order',?,'ai-starter',?,NULL)").run(student.id,now);
    sqlite.prepare("INSERT INTO coaching_credit_ledger VALUES('synthetic-course-grant',?,'grant',1,'synthetic-order',NULL,'合成範例',?)").run(student.id,now);
    sqlite.prepare("INSERT INTO coaching_credit_lots VALUES('synthetic-course-grant',?)").run(expires);
    sqlite.prepare("INSERT INTO coaching_requests VALUES('synthetic-course-request',?,'','pending',NULL,?,?)").run(student.id,now,now);
    sqlite.prepare("INSERT INTO coaching_request_preferences VALUES('synthetic-course-request',?,'afternoon')").run(day);
  }
  if(process.argv[6]==='page-demo'){
    const insert=sqlite.prepare("INSERT INTO coaching_requests VALUES(?,?,?,'pending',NULL,?,?)"),preference=sqlite.prepare('INSERT INTO coaching_request_preferences VALUES(?,?,?)');
    for(let n=0;n<26;n++){const id='synthetic-page-'+String(n).padStart(2,'0'),created=now-n-1,day=new Date(now+8*3600000+(n+5)*86400000).toISOString().slice(0,10);insert.run(id,student.id,'合成分頁示例 '+(n+1),created,created);preference.run(id,day,'morning')}
  }
  if(bookingDemo){
    if(process.argv[6]!=='page-demo')throw Error('Booking demo requires page-demo');
    const admin={id:'preview-admin',email:'admin@example.test'},operationTime=now-8*86400000;
    for(let n=0;n<(longBookingDemo?14:9);n++){
      const id='synthetic-page-'+String(n).padStart(2,'0'),historical=n<3,startsAt=historical?now-6*86400000+n*10800000:now+5*86400000+(n-3)*10800000;
      const assignment=await assignCoachingRequest(db,admin,{id,instructorId:teacher.id,stage:'agreed',expectedRevision:null},operationTime);
      const booking=await confirmCoachingRequest(db,admin,{id,instructorId:teacher.id,expectedRevision:assignment.revision,startsAt,endsAt:startsAt+7200000},operationTime);
      if(n<2)await completeCoaching(db,admin,{id:booking.id,reason:'合成資料：已完成課程'},now,true);
    }
  }
  if(process.argv[9]==='time-issues-demo'){
    if(!longBookingDemo)throw Error('Time issues demo requires student-booking-pages-demo');
    const rows=sqlite.prepare("SELECT b.id,b.starts_at FROM coaching_bookings b JOIN coaching_requests r ON r.booking_id=b.id WHERE b.status='reserved' ORDER BY b.starts_at LIMIT 2").all();
    if(rows.length!==2)throw Error('Time issues demo requires two reserved bookings');
    sqlite.prepare('UPDATE coaching_booking_end_times SET ends_at=? WHERE booking_id=?').run(rows[0].starts_at,rows[0].id);
    sqlite.prepare('DELETE FROM coaching_booking_end_times WHERE booking_id=?').run(rows[1].id);
  }
  if(process.argv[10]==='many-time-issues-demo'){
    if(process.argv[9]!=='time-issues-demo')throw Error('Many time issues demo requires time-issues-demo');
    sqlite.exec("UPDATE coaching_booking_end_times SET ends_at=(SELECT starts_at FROM coaching_bookings WHERE id=booking_id) WHERE booking_id IN (SELECT id FROM coaching_bookings WHERE status='reserved')");
  }
  console.log('Synthetic coaching preview: student@example.test or teacher@example.test / synthetic-only-123 (memory only).');
}
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
async function requestFrom(req,origin){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>32768)throw Error('Request too large');chunks.push(chunk)}const options={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method))options.body=Buffer.concat(chunks);return new Request(origin+req.url,options)}
async function send(res,response){res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))}
createServer(async(req,res)=>{try{
  if(req.headers.host!==`127.0.0.1:${adminPort}`||!['GET','POST'].includes(req.method)){res.writeHead(403).end();return}
  await send(res,await (coachingPreview?previewAdmin:isolatedAdmin)(await requestFrom(req,adminOrigin),adminEnv,ctx));
}catch{res.writeHead(500).end('Preview error')}}).listen(adminPort,'127.0.0.1',()=>console.log(`Admin preview: ${adminOrigin}/`));
createServer(async(req,res)=>{try{
  if(req.headers.host!==`127.0.0.1:${sitePort}`){res.writeHead(403).end();return}
  const url=new URL(req.url,siteOrigin);
  if(url.pathname.startsWith('/api/')){await send(res,await workerApi(await requestFrom(req,siteOrigin),store,siteEnv));return}
  if(req.method!=='GET'){res.writeHead(405).end();return}
  if(url.pathname==='/terms-preview'){const page=await readFile(resolve(root,'scripts/terms-preview.html'));res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(page);return}
  let pathname;try{pathname=decodeURIComponent(url.pathname)}catch{res.writeHead(400).end();return}if(pathname==='/')pathname='/index.html';
  if(!(pathname==='/index.html'||pathname.startsWith('/src/')||pathname.startsWith('/assets/'))||pathname.includes('\\')||pathname.split('/').some(part=>part.startsWith('.'))){res.writeHead(404).end();return}
  const target=resolve(root,'.'+pathname);if(!target.startsWith(root+sep)){res.writeHead(404).end();return}
  let data=await readFile(target);if(pathname==='/index.html')data=Buffer.from(data.toString('utf8').replace('<body>','<body><div style="background:#fff4d8;color:#29213d;padding:10px;text-align:center;font:14px system-ui">本機隔離測試：請使用虛構資料。資料在服務停止時清除；不會付款或送出諮詢。</div>'));
  res.writeHead(200,{'Content-Type':types[extname(pathname).toLowerCase()]??'application/octet-stream','Cache-Control':'no-store'}).end(data);
}catch{res.writeHead(404).end('Not found')}}).listen(sitePort,'127.0.0.1',()=>console.log(`Student preview: ${siteOrigin}/`));
