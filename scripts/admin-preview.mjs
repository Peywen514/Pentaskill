// Local-only, synthetic data and simulated identity. Never use this as authentication.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { isolatedAdmin } from '../server/admin-isolated.mjs';

const sqlite = new DatabaseSync(':memory:');
for (const name of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0004_ecpay_orders.sql','0006_course_videos.sql','0007_finance.sql']) sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
const insert = sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)');
insert.run('preview-admin','admin@example.test','測試管理員','not-a-password','admin',1,Date.now());
insert.run('preview-student','student@example.test','測試學員','not-a-password','student',1,Date.now());
insert.run('preview-instructor','teacher@example.test','測試講師','not-a-password','instructor',1,Date.now());
const db = {prepare(sql){return {values:[],bind(...v){this.values=v;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},execute(){return {results:sqlite.prepare(sql).all(...this.values)}},async all(){return this.execute()}}},async batch(statements){sqlite.exec('BEGIN');try{const results=statements.map(statement=>statement.execute());sqlite.exec('COMMIT');return results}catch(error){sqlite.exec('ROLLBACK');throw error}}};
const previewRole=process.env.PENTASKILL_PREVIEW_ROLE??'admin';
if(!['admin','instructor'].includes(previewRole))throw Error('PENTASKILL_PREVIEW_ROLE must be admin or instructor');
const port=Number(process.env.PENTASKILL_PREVIEW_PORT??4175);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local preview port');
const videoPreview=process.env.PENTASKILL_PREVIEW_VIDEO==='true';
if(videoPreview){const row=sqlite.prepare("SELECT data FROM courses WHERE id='ai-starter'").get(),data=JSON.parse(row.data);data.courseUnits=[{id:'synthetic-unit',title:'測試單元',chapters:[{id:'synthetic-ready',title:'已處理影片'},{id:'synthetic-empty',title:'尚未綁定影片'}]}];sqlite.prepare("UPDATE courses SET data=? WHERE id='ai-starter'").run(JSON.stringify(data));sqlite.prepare('INSERT INTO course_videos(course_id,chapter_id,stream_video_id) VALUES (?,?,?)').run('ai-starter','synthetic-ready','0123456789abcdef0123456789abcdef')}
const financePreview=process.env.PENTASKILL_PREVIEW_FINANCE==='true';
if(financePreview){const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).format(new Date()),row=sqlite.prepare("SELECT data FROM courses WHERE id='ai-starter'").get(),data=JSON.parse(row.data);data.instructorUserId='preview-instructor';sqlite.prepare("UPDATE courses SET data=? WHERE id='ai-starter'").run(JSON.stringify(data));const insertRecord=sqlite.prepare('INSERT INTO finance_records(id,month,kind,income_type,course_id,pay_method,worked_minutes,hourly_rate,source_income_id,payee_user_id,amount,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');for(const [id,kind,incomeType,course,method,minutes,rate,source,payee,amount] of [['sample-income','income','recorded','ai-starter',null,null,null,null,null,100000],['sample-share','instructor',null,'ai-starter','share',null,null,'sample-income','preview-instructor',20000],['sample-teacher','instructor',null,'ai-starter','hourly',60,20000,null,'preview-instructor',20000],['sample-staff','employee',null,null,null,null,null,null,'preview-student',30000],['sample-cost','expense',null,null,null,null,null,null,null,5000]])insertRecord.run(id,month,kind,incomeType,course,method,minutes,rate,source,payee,amount,'合成測試資料','preview-admin',Date.now())}
const stagePreview=process.env.PENTASKILL_PREVIEW_STAGE==='true';if(stagePreview&&!financePreview)throw Error('Stage sales preview requires finance preview');
if(stagePreview)sqlite.prepare('INSERT INTO payment_orders(merchant_trade_no,user_id,course_id,course_title,amount,status,created_at,paid_at,ecpay_trade_no) VALUES (?,?,?,?,?,?,?,?,?)').run('synthetic-order','preview-student','ai-starter','合成錄播課程',1680,'paid',Date.now(),Date.now(),'synthetic-trade');
const env = {DB:db,ADMIN_EMAIL:'admin@example.test',ADMIN_ACCESS_AUD:'local-preview',ADMIN_ORIGIN:`http://127.0.0.1:${port}`,INSTRUCTOR_ENABLED:'true',INSTRUCTOR_REVISION_KEY:'local-preview-only-0123456789abcdef',...(financePreview?{FINANCE_ENABLED:'true'}:{}),...(stagePreview?{FINANCE_TEST_SALES_ENABLED:'true',ECPAY_MODE:'stage'}:{}),...(videoPreview?{COURSE_VIDEO_ADMIN_ENABLED:'true',STREAM:{video:()=>({details:async()=>({requireSignedURLs:true,readyToStream:true,duration:125})})}}:{})};
const ctx = {access:{aud:'local-preview',getIdentity:async()=>({email:previewRole==='admin'?'admin@example.test':'teacher@example.test'})}};
createServer(async (req,res)=>{
  if (req.headers.host !== `127.0.0.1:${port}` || !['GET','POST'].includes(req.method)) {res.writeHead(403);res.end('Forbidden');return}
  try {
    const chunks=[];let size=0;
    for await (const chunk of req) {size+=chunk.length;if(size>32768){res.writeHead(413);res.end('Too large');return}chunks.push(chunk)}
    const options={method:req.method,headers:req.headers};
    if(req.method==='POST') options.body=Buffer.concat(chunks);
    const response=await isolatedAdmin(new Request(`http://127.0.0.1:${port}${req.url}`,options),env,ctx);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end('Preview error')}
}).listen(port,'127.0.0.1',()=>console.log(`Local test only (${previewRole}): http://127.0.0.1:${port}/`));
