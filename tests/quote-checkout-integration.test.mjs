import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {workerApi} from '../server/worker.mjs';
import {AuthError} from '../server/auth-core.mjs';
import {checkMacValue,taipeiDate} from '../server/ecpay.mjs';
import {purchaseTermsVersion} from '../src/purchase-terms.js';

test('隔離測試報價結帳到課程及個教權益，其他學員不得查看',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec('PRAGMA foreign_keys=ON');
    for(const f of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0004_ecpay_orders.sql','0005_course_favorites.sql','0006_course_videos.sql','0008_coaching_quotes.sql','0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql','0013_quote_test_orders.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    for(const [id,role] of [['a','student'],['b','student'],['admin','admin']])sql.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES(?,?,?,?,?,1,0)').run(id,id+'@example.test',id,'fake',role);
    const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(statements){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
    const store={db,async requireRole(token){if(!['a','b'].includes(token))throw new AuthError('請先登入',401);return {id:token}}};
    const quote='12345678-1234-4234-8234-123456789abc',now=Date.now();
    sql.prepare('INSERT INTO coaching_quotes VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(quote,'a','ai-starter','合成課程','合成方案',500,2,now+86400000,'admin',now,null);
    const env={CLOUD_PREVIEW:'true',QUOTE_TEST_PAYMENTS_ENABLED:'true',COACHING_CREDITS_ENABLED:'true',ECPAY_MODE:'stage',ECPAY_MERCHANT_ID:'test',ECPAY_HASH_KEY:'key',ECPAY_HASH_IV:'iv',ECPAY_SITE_ORIGIN:'https://test.example'};
    const post=(path,token,body)=>new Request('https://test.example'+path,{method:'POST',headers:{Cookie:token?'__Host-pentaskill_session='+token:'',Origin:'https://test.example','Content-Type':'application/json','X-PentaSkill-Client':'web'},body:JSON.stringify(body)});
    const checkout=(token,version=purchaseTermsVersion)=>post('/api/payments/ecpay/quote-checkout',token,{quoteId:quote,termsVersion:version});
    assert.equal((await workerApi(checkout(''),store,env)).status,401);
    assert.equal((await workerApi(checkout('b'),store,env)).status,404);
    assert.equal((await workerApi(checkout('a','wrong'),store,env)).status,400);
    assert.equal((await workerApi(checkout('a'),store,{...env,CLOUD_PREVIEW:'false'})).status,503);
    const response=await workerApi(checkout('a'),store,env);assert.equal(response.status,200);const order=await response.json();
    const payload={MerchantID:'test',MerchantTradeNo:order.merchantTradeNo,TradeNo:'trade123',TradeAmt:'500',RtnCode:'1',SimulatePaid:'0',PaymentDate:taipeiDate(Date.now())};payload.CheckMacValue=checkMacValue(payload,'key','iv');
    const notify=()=>new Request('https://test.example/api/payments/ecpay/quote-notify',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(payload)});
    assert.equal((await workerApi(notify(),store,env)).status,200);assert.equal((await workerApi(notify(),store,env)).status,200);
    const get=(path,token)=>new Request('https://test.example'+path,{headers:{Cookie:'__Host-pentaskill_session='+token}});
    assert.equal((await (await workerApi(get('/api/my-courses','a'),store,env)).json()).courses.length,1);
    assert.equal((await (await workerApi(get('/api/my-courses','b'),store,env)).json()).courses.length,0);
    assert.equal((await (await workerApi(get('/api/coaching-credits','a'),store,env)).json()).available,2);
    assert.equal((await (await workerApi(get('/api/coaching-credits','b'),store,env)).json()).available,0);
    const orders=await (await workerApi(get('/api/payments/orders','a'),store,env)).json();assert.equal(orders.orders[0].type,'quote');assert.equal(orders.orders[0].status,'paid');
    assert.equal((await (await workerApi(get('/api/payments/orders','b'),store,env)).json()).orders.length,0);
    assert.equal((await workerApi(post('/api/payments/ecpay/checkout','a',{courseId:'ai-starter',termsVersion:purchaseTermsVersion}),store,env)).status,409);
    const data=JSON.parse(sql.prepare("SELECT data FROM courses WHERE id='ai-starter'").get().data);data.courseUnits=[{id:'unit',title:'單元',chapters:[{id:'chapter',title:'章節'}]}];
    sql.prepare("UPDATE courses SET data=? WHERE id='ai-starter'").run(JSON.stringify(data));
    sql.prepare('INSERT INTO course_videos(course_id,chapter_id,stream_video_id) VALUES(?,?,?)').run('ai-starter','chapter','0123456789abcdef0123456789abcdef');
    const videoEnv={...env,COURSE_VIDEO_ENABLED:'true',STREAM:{video:()=>({details:async()=>({requireSignedURLs:true,readyToStream:true}),generateToken:async()=>'synthetic'})}};
    assert.equal((await workerApi(post('/api/course-video','a',{courseId:'ai-starter',chapterId:'chapter'}),store,videoEnv)).status,200);
    assert.equal((await workerApi(post('/api/course-video','b',{courseId:'ai-starter',chapterId:'chapter'}),store,videoEnv)).status,403);
  }finally{sql.close()}
});
