// Experimental single Worker: Access context and the data boundary stay together.
// Never bind this prototype to production data before separate security review.
import { D1AuthStore } from './d1-store.mjs';
import { LearningStore } from './learning-store.mjs';
import { AuthError, normalizeEmail, validatePassword, hashPassword } from './auth-core.mjs';
import { html, js } from './admin-isolated-ui.mjs';
import { validateCourse } from '../src/domain.js';
import { randomUUID } from 'node:crypto';
import { instructorCourseView } from './instructor-course-view.mjs';
import { html as instructorHtml, js as instructorJs } from './instructor-isolated-ui.mjs';
import { prepareTusUpload } from './stream-tus.mjs';
import { videoPanel } from './admin-isolated-ui.mjs';
import { js as adminVideoJs } from './admin-video-bundle.mjs';
import {adminFinance,addFinanceRecord,voidFinanceRecord,reconcileRecordedShare} from './finance-store.mjs';
import {financePanel,financeJs,stageSalesPanel,stageSalesJs} from './finance-ui.mjs';
import {stageSales} from './finance-stage-sales.mjs';
import {createCoachingQuote,revokeCoachingQuote,listCoachingQuotes} from './coaching-quotes.mjs';
import {quotePanel,quoteJs} from './coaching-quote-ui.mjs';

const headers = {'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'};
const reply = (status, value) => new Response(JSON.stringify(value), {status, headers});
function quoteSiteOrigin(value) {try{const url=new URL(value);return url.origin===value&&(url.protocol==='https:'||(url.protocol==='http:'&&url.hostname==='127.0.0.1'))?url.origin:null}catch{return null}}
const writeRoutes = new Set(['/api/category','/api/course','/api/role','/api/member','/api/member/update','/api/course-video/bind','/api/course-video/upload','/api/finance/record','/api/finance/void','/api/finance/share/reconcile','/api/coaching-quote/create','/api/coaching-quote/revoke']);
async function revision(row) {
  const bytes = new TextEncoder().encode(JSON.stringify([row.data,row.category_id,row.published,row.featured,row.position,row.updated_at]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
async function conflictOrDenied(db,actor,message) {
  const current=await db.prepare('SELECT role,active,email FROM users WHERE id=?').bind(actor.id).first();
  if(!current || current.role!=='admin' || current.active!==1 || current.email!==actor.email) throw new AuthError('未授權',403);
  throw new AuthError(message,409);
}
function courseDetails(input) {
  if(!input || typeof input!=='object' || Array.isArray(input))throw new AuthError('課程內容格式不正確');
  const output={};
  for(const [key,max] of Object.entries({subtitle:160,description:1000,instructor:80,duration:50}))if(Object.hasOwn(input,key)){
    if(typeof input[key]!=='string' || input[key].trim().length>max)throw new AuthError('課程內容格式不正確');
    output[key]=input[key].trim();
  }
  if(Object.hasOwn(input,'lessons')){
    if(!Number.isSafeInteger(input.lessons)||input.lessons<1||input.lessons>10000)throw new AuthError('單元數需為 1–10000 的整數');
    output.lessons=input.lessons;
  }
  return output;
}
function courseOutline(input,existing=[]) {
  if(!Array.isArray(input) || input.length>30 || !Array.isArray(existing))throw new AuthError('單元資料格式不正確');
  const ids=new Set(),unitIds=new Set(),validId=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id),cleanTitle=value=>{
    if(typeof value!=='string' || !value.trim() || value.trim().length>80)throw new AuthError('章節及單元名稱需為 1–80 字');return value.trim();
  };
  const oldUnits=new Map();
  for(const unit of existing){
    if(!unit || !validId(unit.id) || !Array.isArray(unit.chapters) || oldUnits.has(unit.id))throw new AuthError('既有單元格式無法編輯',409);
    oldUnits.set(unit.id,unit);
  }
  let total=0;
  const output=input.map(unit=>{
    if(!unit || !validId(unit.id) || ids.has(unit.id) || !Array.isArray(unit.chapters))throw new AuthError('單元資料格式不正確');
    ids.add(unit.id);unitIds.add(unit.id);const old=oldUnits.get(unit.id),oldChapters=new Map(),chapterIds=new Set();
    for(const chapter of old?.chapters??[]){if(!chapter || !validId(chapter.id)||oldChapters.has(chapter.id))throw new AuthError('既有章節格式無法編輯',409);oldChapters.set(chapter.id,chapter)}
    const chapters=unit.chapters.map(chapter=>{
      if(!chapter || !validId(chapter.id) || ids.has(chapter.id))throw new AuthError('章節資料格式不正確');
      ids.add(chapter.id);chapterIds.add(chapter.id);total++;return {...oldChapters.get(chapter.id),id:chapter.id,title:cleanTitle(chapter.title)};
    });
    if([...oldChapters.keys()].some(id=>!chapterIds.has(id)))throw new AuthError('目前不支援刪除或移動既有章節',409);
    return {...old,id:unit.id,title:cleanTitle(unit.title),chapters};
  });
  if([...oldUnits.keys()].some(id=>!unitIds.has(id)))throw new AuthError('目前不支援刪除既有單元',409);
  if(total>100)throw new AuthError('每門課程最多 100 個章節');
  return output;
}
function updateOutline(body,existing) {
  if(body.outline===undefined)return {};
  if(Object.hasOwn(existing,'chapters'))throw new AuthError('既有課程結構需要先確認，暫不能修改單元',409);
  const courseUnits=courseOutline(body.outline,Object.hasOwn(existing,'courseUnits')?existing.courseUnits:[]);
  return {courseUnits,lessons:courseUnits.length};
}

async function readWriteBody(request, env, url) {
  if (!env.ADMIN_ORIGIN || url.origin !== env.ADMIN_ORIGIN || request.headers.get('Origin') !== env.ADMIN_ORIGIN || request.headers.get('X-PentaSkill-Client') !== 'admin' || (request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')) throw new AuthError('請從測試後台操作',403);
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type') ?? '')) throw new AuthError('請使用 JSON 格式',415);
  const reader=request.body?.getReader(),chunks=[];let size=0;
  if (reader) for (;;) {const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();throw new AuthError('資料過大',413)}chunks.push(value)}
  const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length}
  let body;try{body=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new AuthError('資料格式不正確')}
  if(!body || typeof body !== 'object' || Array.isArray(body))throw new AuthError('資料格式不正確');
  return body;
}

export async function isolatedAdmin(request, env, ctx) {
  try {
    if (!env.DB || !env.ADMIN_EMAIL || !env.ADMIN_ACCESS_AUD || !ctx?.access) return reply(403,{error:'未授權'});
    const aud = Array.isArray(ctx.access.aud) ? ctx.access.aud : [ctx.access.aud];
    if (!aud.includes(env.ADMIN_ACCESS_AUD)) return reply(403,{error:'未授權'});
    const identity = await ctx.access.getIdentity();
    const email = typeof identity?.email === 'string' ? identity.email.trim().toLowerCase() : '';
    if (!email) return reply(403,{error:'未授權'});
    const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
    const actor = await db.prepare('SELECT id,email,name,role,active FROM users WHERE email=?').bind(email).first();
    const admin=actor?.active===1 && actor.role==='admin' && email===env.ADMIN_EMAIL.trim().toLowerCase();
    const instructor=actor?.active===1 && actor.role==='instructor' && env.INSTRUCTOR_ENABLED==='true' && typeof env.INSTRUCTOR_REVISION_KEY==='string' && env.INSTRUCTOR_REVISION_KEY.length>=32;
    if (!admin && !instructor) return reply(403,{error:'未授權'});
    const url = new URL(request.url);
    const store = new D1AuthStore(db), learning = new LearningStore(db);
    if(instructor) {
      if(request.method==='GET' && url.pathname==='/') return new Response(instructorHtml,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'}});
      if(request.method==='GET' && url.pathname==='/instructor-ui.js') return new Response(instructorJs,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
      if(request.method==='GET' && url.pathname==='/api/instructor/catalog') {
        const [categories,rows]=await db.batch([
          db.prepare('SELECT id,name,position FROM course_categories ORDER BY position,name'),
          db.prepare("SELECT c.id,c.data,c.category_id,c.published,c.featured,c.position,c.updated_at,k.name AS category FROM courses c JOIN course_categories k ON k.id=c.category_id WHERE json_extract(c.data,'$.instructorUserId')=? ORDER BY c.position,c.id").bind(actor.id)
        ]);
        return reply(200,{categories:categories.results,courses:rows.results.map(row=>instructorCourseView(row,env.INSTRUCTOR_REVISION_KEY))});
      }
      if(request.method==='POST' && url.pathname==='/api/instructor/course') {
        const body=await readWriteBody(request,env,url),allowed=['id','revision','title','categoryId','stage','details','outline'];
        if(Object.keys(body).some(key=>!allowed.includes(key)))throw new AuthError('無法修改此欄位',403);
        if(body.details!==undefined && (!body.details || typeof body.details!=='object' || Array.isArray(body.details) || Object.keys(body.details).some(key=>!['subtitle','description','duration','lessons'].includes(key))))throw new AuthError('無法修改此欄位',403);
        if(typeof body.categoryId!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.categoryId))throw new AuthError('分類不正確');
        const details=body.details===undefined?{}:courseDetails(body.details);
        if(!Object.hasOwn(body,'id')) {
          let validated;try{validated=validateCourse({...body,price:0,coachingPrice:0,published:false})}catch(error){throw new AuthError(error.message)}
          const outline=updateOutline(Object.hasOwn(body,'outline')?body:{...body,outline:[]},{});
          return reply(200,await learning.saveCourse(actor,{...validated,categoryId:body.categoryId,...details,...outline,instructor:actor.name},{requireActiveAdmin:true,guardRole:'instructor',ownerId:actor.id}));
        }
        if(typeof body.id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.id))throw new AuthError('課程不正確');
        const current=await db.prepare('SELECT id,data,category_id,published,featured,position,updated_at FROM courses WHERE id=?').bind(body.id).first();
        if(!current)throw new AuthError('找不到課程',404);
        const existing=JSON.parse(current.data);
        if(existing.instructorUserId!==actor.id)throw new AuthError('無法編輯此課程',403);
        if(typeof body.revision!=='string' || body.revision!==instructorCourseView(current,env.INSTRUCTOR_REVISION_KEY).revision)throw new AuthError('課程已變更，請重新整理後再編輯',409);
        if(!await db.prepare('SELECT id FROM course_categories WHERE id=?').bind(body.categoryId).first())throw new AuthError('分類不存在',404);
        let validated;try{validated=validateCourse({title:body.title,stage:body.stage,price:existing.price,coachingPrice:existing.coachingPrice,published:Boolean(current.published)})}catch(error){throw new AuthError(error.message)}
        const outline=updateOutline(body,existing);
        const data={...existing,title:validated.title,stage:validated.stage,...details,...outline};
        if(Array.isArray(data.courseUnits))data.lessons=data.courseUnits.length;
        const [result]=await db.batch([
          db.prepare("UPDATE courses SET category_id=?,data=?,updated_at=? WHERE id=? AND data=? AND category_id=? AND published=? AND featured=? AND position=? AND updated_at=? AND json_extract(data,'$.instructorUserId')=? AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='instructor' AND active=1) RETURNING id").bind(body.categoryId,JSON.stringify(data),Date.now(),current.id,current.data,current.category_id,current.published,current.featured,current.position,current.updated_at,actor.id,actor.id,actor.email),
          db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'course.instructor-save',current.id,JSON.stringify({title:data.title}),Date.now())
        ]);
        if(!result.results.length){const live=await db.prepare('SELECT email,role,active FROM users WHERE id=?').bind(actor.id).first();if(!live||live.role!=='instructor'||live.active!==1||live.email!==actor.email)throw new AuthError('未授權',403);throw new AuthError('課程已變更，請重新整理後再編輯',409)}
        return reply(200,{id:current.id});
      }
      return reply(403,{error:'未授權'});
    }
    if (request.method === 'GET' && url.pathname === '/') return new Response(html.replace('</main>',(env.COURSE_VIDEO_ADMIN_ENABLED==='true'?videoPanel:'')+(env.FINANCE_ENABLED==='true'?financePanel:'')+(env.FINANCE_ENABLED==='true'&&env.FINANCE_TEST_SALES_ENABLED==='true'&&env.ECPAY_MODE==='stage'?stageSalesPanel:'')+(env.COACHING_QUOTES_ENABLED==='true'?quotePanel:'')+'</main>'),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' https://*.videodelivery.net https://*.cloudflarestream.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET'&&url.pathname==='/coaching-quote-ui.js'&&env.COACHING_QUOTES_ENABLED==='true')return new Response(quoteJs,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET'&&url.pathname==='/api/coaching-quote/list'){
      if(env.COACHING_QUOTES_ENABLED!=='true')throw new AuthError('專屬報價尚未開放',503);
      return reply(200,{...await listCoachingQuotes(db,Number(url.searchParams.get('page')??1)),siteOrigin:quoteSiteOrigin(env.QUOTE_SITE_ORIGIN)});
    }
    if (request.method === 'GET' && url.pathname === '/admin-ui.js') return new Response(js,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET'&&url.pathname==='/finance-ui.js'&&env.FINANCE_ENABLED==='true')return new Response(financeJs,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET'&&url.pathname==='/finance-stage-sales.js'&&env.FINANCE_ENABLED==='true'&&env.FINANCE_TEST_SALES_ENABLED==='true'&&env.ECPAY_MODE==='stage')return new Response(stageSalesJs,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(request.method==='GET'&&url.pathname==='/api/finance'){
      if(env.FINANCE_ENABLED!=='true')throw new AuthError('財務功能尚未開放',503);
      return reply(200,await adminFinance(db,url.searchParams.get('month')));
    }
    if(request.method==='GET'&&url.pathname==='/api/finance/people'){
      if(env.FINANCE_ENABLED!=='true')throw new AuthError('財務功能尚未開放',503);
      const rows=await db.prepare('SELECT id,name,role,active FROM users ORDER BY name,id LIMIT 1001').all();
      if(rows.results.length>1000)throw new AuthError('帳號數量超過目前可載入的上限',503);
      return reply(200,{people:rows.results.map(row=>({id:row.id,name:row.name,role:row.role,active:!!row.active}))});
    }
    if(request.method==='GET'&&url.pathname==='/api/finance/stage-sales')return reply(200,await stageSales(db,url.searchParams.get('month'),env));
    if (request.method === 'GET' && url.pathname === '/admin-video.js' && env.COURSE_VIDEO_ADMIN_ENABLED==='true') return new Response(adminVideoJs,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if (request.method === 'GET' && url.pathname === '/api/members') return reply(200,await store.listMembers({search:url.searchParams.get('search')??'',role:url.searchParams.get('role')??'',page:url.searchParams.get('page')??1}));
    if (request.method === 'GET' && url.pathname === '/api/instructors') {
      const rows=await db.prepare("SELECT id,name FROM users WHERE role='instructor' AND active=1 ORDER BY name,id").all();
      return reply(200,{instructors:rows.results});
    }
    if(request.method==='GET' && url.pathname==='/api/course-video/status'){
      if(env.COURSE_VIDEO_ADMIN_ENABLED!=='true'||typeof env.STREAM?.video!=='function')throw new AuthError('影片管理尚未開放',503);
      const courseId=url.searchParams.get('courseId'),chapterId=url.searchParams.get('chapterId'),validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
      if(!validId(courseId)||!validId(chapterId))throw new AuthError('影片資料不正確');
      const course=await db.prepare('SELECT data FROM courses WHERE id=?').bind(courseId).first();
      if(!course)throw new AuthError('課程不存在',404);
      const data=JSON.parse(course.data);
      if(!Array.isArray(data.courseUnits)||!data.courseUnits.some(unit=>Array.isArray(unit?.chapters)&&unit.chapters.some(chapter=>chapter?.id===chapterId)))throw new AuthError('章節不存在',404);
      const row=await db.prepare('SELECT stream_video_id FROM course_videos WHERE course_id=? AND chapter_id=?').bind(courseId,chapterId).first();
      if(!row)return reply(200,{state:'missing',durationSeconds:null});
      if(!/^[a-f0-9]{32}$/i.test(row.stream_video_id))throw new AuthError('影片設定不正確',503);
      const details=await env.STREAM.video(row.stream_video_id).details();
      const state=details.requireSignedURLs!==true?'private-required':details.status?.state==='error'?'error':details.readyToStream===true?'ready':'processing';
      const durationSeconds=state==='ready'&&Number.isFinite(details.duration)&&details.duration>=0?Math.ceil(details.duration):null;
      return reply(200,{state,durationSeconds});
    }
    if (request.method === 'GET' && url.pathname === '/api/catalog') {
      const [categories,rows]=await db.batch([
        db.prepare('SELECT id,name,position FROM course_categories ORDER BY position,name'),
        db.prepare('SELECT c.id,c.data,c.category_id,c.published,c.featured,c.position,c.updated_at,k.name AS category FROM courses c JOIN course_categories k ON k.id=c.category_id ORDER BY c.position,c.id')
      ]);
      const courses=await Promise.all(rows.results.map(async row=>({...JSON.parse(row.data),id:row.id,categoryId:row.category_id,category:row.category,published:!!row.published,featured:!!row.featured,position:row.position,revision:await revision(row)})));
      return reply(200,{categories:categories.results,courses});
    }
    if(request.method === 'POST' && writeRoutes.has(url.pathname)) {
      const body=await readWriteBody(request,env,url);
      if(url.pathname.startsWith('/api/coaching-quote/')) {
        if(env.COACHING_QUOTES_ENABLED!=='true')throw new AuthError('專屬報價尚未開放',503);
        if(url.pathname==='/api/coaching-quote/create'){
          const result=await createCoachingQuote(db,actor,body);
          return reply(200,{...result,siteOrigin:quoteSiteOrigin(env.QUOTE_SITE_ORIGIN)});
        }
        return reply(200,await revokeCoachingQuote(db,actor,body.id));
      }
      if(url.pathname==='/api/finance/record'){
        if(env.FINANCE_ENABLED!=='true')throw new AuthError('財務功能尚未開放',503);
        return reply(200,await addFinanceRecord(db,actor,body));
      }
      if(url.pathname==='/api/finance/void'){
        if(env.FINANCE_ENABLED!=='true')throw new AuthError('財務功能尚未開放',503);
        return reply(200,await voidFinanceRecord(db,actor,body));
      }
      if(url.pathname==='/api/finance/share/reconcile'){
        if(env.FINANCE_ENABLED!=='true')throw new AuthError('財務功能尚未開放',503);
        return reply(200,await reconcileRecordedShare(db,actor,body));
      }
      if(url.pathname==='/api/course-video/upload'){
        if(env.COURSE_VIDEO_ADMIN_ENABLED!=='true')throw new AuthError('影片上傳尚未開放',503);
        const {courseId,chapterId,revision:expected,fileSize}=body,protocol=body.protocol??'basic',validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
        if(!['basic','tus'].includes(protocol)||(protocol==='basic'&&typeof env.STREAM?.createDirectUpload!=='function'))throw new AuthError('影片上傳尚未開放',503);
        const maxDuration=Number(env.COURSE_VIDEO_MAX_DURATION_SECONDS);
        if(!Number.isSafeInteger(maxDuration)||maxDuration<1||maxDuration>86400)throw new AuthError('影片上傳設定不完整',503);
        if(!validId(courseId)||!validId(chapterId)||typeof expected!=='string'||!Number.isSafeInteger(fileSize)||fileSize<=0||fileSize>(protocol==='basic'?200000000:30000000000))throw new AuthError('影片資料或大小不正確');
        const current=await db.prepare('SELECT id,data,category_id,published,featured,position,updated_at FROM courses WHERE id=?').bind(courseId).first();
        if(!current)throw new AuthError('課程不存在',404);
        if(expected!==await revision(current))throw new AuthError('課程已變更，請重新整理後再操作',409);
        const data=JSON.parse(current.data);
        if(!Array.isArray(data.courseUnits)||!data.courseUnits.some(unit=>Array.isArray(unit?.chapters)&&unit.chapters.some(chapter=>chapter?.id===chapterId)))throw new AuthError('章節不存在',404);
        if(await db.prepare('SELECT course_id FROM course_videos WHERE course_id=? AND chapter_id=?').bind(courseId,chapterId).first())throw new AuthError('章節已有影片',409);
        const live=await db.prepare('SELECT id FROM users WHERE id=? AND email=? AND role=? AND active=1').bind(actor.id,actor.email,'admin').first();
        if(!live)throw new AuthError('未授權',403);
        const upload=protocol==='tus'?await prepareTusUpload({accountId:env.CLOUDFLARE_STREAM_ACCOUNT_ID,apiToken:env.CLOUDFLARE_STREAM_API_TOKEN,fileSize,maxDurationSeconds:maxDuration,creator:actor.id}):await env.STREAM.createDirectUpload({maxDurationSeconds:maxDuration,requireSignedURLs:true,creator:actor.id,expiry:new Date(Date.now()+30*60*1000).toISOString()});
        const stillAdmin=await db.prepare('SELECT id FROM users WHERE id=? AND email=? AND role=? AND active=1').bind(actor.id,actor.email,'admin').first();
        const latest=await db.prepare('SELECT id,data,category_id,published,featured,position,updated_at FROM courses WHERE id=?').bind(courseId).first();
        if(!stillAdmin)throw new AuthError('未授權',403);
        if(!latest||expected!==await revision(latest)||await db.prepare('SELECT course_id FROM course_videos WHERE course_id=? AND chapter_id=?').bind(courseId,chapterId).first())throw new AuthError('課程已變更或章節已有影片',409);
        let uploadUrl;try{uploadUrl=new URL(upload.uploadURL)}catch{throw new AuthError('影片上傳服務回應不正確',503)}
        const videoId=protocol==='tus'?upload.videoId:upload.id;
        if(uploadUrl.protocol!=='https:'||(protocol==='basic'&&uploadUrl.hostname!=='upload.videodelivery.net')||uploadUrl.username||uploadUrl.password||typeof videoId!=='string'||!/^[a-f0-9]{32}$/i.test(videoId))throw new AuthError('影片上傳服務回應不正確',503);
        const audit=await db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(randomUUID(),actor.id,'course.video-upload-prepare',courseId,JSON.stringify({chapterId}),Date.now(),actor.id,actor.email).first();
        if(!audit)throw new AuthError('未授權',403);
        return reply(200,{uploadURL:uploadUrl.href,videoId});
      }
      if(url.pathname==='/api/course-video/bind'){
        if(env.COURSE_VIDEO_ADMIN_ENABLED!=='true'||typeof env.STREAM?.video!=='function')throw new AuthError('影片管理尚未開放',503);
        const {courseId,chapterId,videoId,revision:expected}=body,validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
        if(!validId(courseId)||!validId(chapterId)||typeof videoId!=='string'||!/^[a-f0-9]{32}$/i.test(videoId)||typeof expected!=='string')throw new AuthError('影片資料不正確');
        const current=await db.prepare('SELECT id,data,category_id,published,featured,position,updated_at FROM courses WHERE id=?').bind(courseId).first();
        if(!current)throw new AuthError('課程不存在',404);
        if(expected!==await revision(current))throw new AuthError('課程已變更，請重新整理後再操作',409);
        const data=JSON.parse(current.data);
        if(!Array.isArray(data.courseUnits)||!data.courseUnits.some(unit=>Array.isArray(unit?.chapters)&&unit.chapters.some(chapter=>chapter?.id===chapterId)))throw new AuthError('章節不存在',404);
        const details=await env.STREAM.video(videoId).details();
        if(details.requireSignedURLs!==true)throw new AuthError('影片尚未設為需要私人觀看憑證',409);
        const [result]=await db.batch([
          db.prepare("INSERT INTO course_videos(course_id,chapter_id,stream_video_id) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM courses WHERE id=? AND data=? AND category_id=? AND published=? AND featured=? AND position=? AND updated_at=?) AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) ON CONFLICT(course_id,chapter_id) DO NOTHING RETURNING course_id").bind(courseId,chapterId,videoId,courseId,current.data,current.category_id,current.published,current.featured,current.position,current.updated_at,actor.id,actor.email),
          db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'course.video-bind',courseId,JSON.stringify({chapterId}),Date.now())
        ]);
        if(!result.results.length){
          // A successful bind may have lost its response. Accept an exact retry only
          // while both the course revision and the administrator remain unchanged.
          const same=await db.prepare("SELECT 1 AS found FROM course_videos WHERE course_id=? AND chapter_id=? AND stream_video_id=? AND EXISTS (SELECT 1 FROM courses WHERE id=? AND data=? AND category_id=? AND published=? AND featured=? AND position=? AND updated_at=?) AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)").bind(courseId,chapterId,videoId,courseId,current.data,current.category_id,current.published,current.featured,current.position,current.updated_at,actor.id,actor.email).first();
          if(!same)await conflictOrDenied(db,actor,'課程已變更或章節已有影片');
        }
        return reply(200,{ok:true});
      }
      if(url.pathname === '/api/member/update') {
        const name=typeof body.name==='string'?body.name.trim():'',email=normalizeEmail(body.email),expected=body.expected;
        if(typeof body.userId!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.userId) || name.length<2 || name.length>50 || !['student','instructor'].includes(body.role) || typeof body.active!=='boolean' || !expected || typeof expected.name!=='string' || typeof expected.email!=='string' || !['student','instructor'].includes(expected.role) || typeof expected.active!=='boolean' || typeof expected.emailVerified!=='boolean') throw new AuthError('會員資料不正確');
        const current=await db.prepare('SELECT id,name,email,role,active,email_verified FROM users WHERE id=?').bind(body.userId).first();
        if(!current)throw new AuthError('找不到會員',404);
        if(current.id===actor.id || !['student','instructor'].includes(current.role))throw new AuthError('無法編輯此帳號',403);
        if(current.name!==expected.name || current.email!==expected.email || current.role!==expected.role || Boolean(current.active)!==expected.active || Boolean(current.email_verified)!==expected.emailVerified)throw new AuthError('會員資料已變更，請重新搜尋後再編輯',409);
        const changed=['name','email','role','active'].filter(key=>({name,email,role:body.role,active:body.active})[key]!==({name:current.name,email:current.email,role:current.role,active:Boolean(current.active)})[key]);
        if(!changed.length)return reply(200,{ok:true,unchanged:true});
        const auditId=randomUUID(),now=Date.now(),revoke=changed.some(key=>['email','role','active'].includes(key));
        let result;
        try {
          [result]=await db.batch([
            db.prepare("UPDATE users SET name=?,email=?,role=?,active=?,email_verified=CASE WHEN email<>? THEN 0 ELSE email_verified END WHERE id=? AND name=? AND email=? AND role=? AND active=? AND email_verified=? AND id<>? AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(name,email,body.role,body.active?1:0,email,current.id,current.name,current.email,current.role,current.active,current.email_verified,actor.id,actor.id,actor.email),
            db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(auditId,actor.id,'member.update',current.id,JSON.stringify({fields:changed}),now),
            db.prepare('DELETE FROM sessions WHERE user_id=? AND ?=1 AND EXISTS (SELECT 1 FROM admin_audit WHERE id=?)').bind(current.id,revoke?1:0,auditId),
            db.prepare('INSERT INTO role_changes(id,user_id,previous_role,new_role,changed_at) SELECT ?,?,?,?,? WHERE ?=1 AND EXISTS (SELECT 1 FROM admin_audit WHERE id=?)').bind(randomUUID(),current.id,current.role,body.role,now,changed.includes('role')?1:0,auditId)
          ]);
        } catch(error) {
          const duplicate=await db.prepare('SELECT id FROM users WHERE email=?').bind(email).first();
          if(duplicate && duplicate.id!==current.id)throw new AuthError('此電子郵件已被使用',409);
          throw error;
        }
        if(!result.results.length)await conflictOrDenied(db,actor,'會員資料已變更，請重新搜尋後再編輯');
        return reply(200,{ok:true});
      }
      if(url.pathname === '/api/member') {
        const email=normalizeEmail(body.email),name=typeof body.name==='string'?body.name.trim():'';
        if(name.length<2 || name.length>50) throw new AuthError('稱呼需為 2–50 個字');
        if(!['student','instructor'].includes(body.role)) throw new AuthError('只能新增學員或講師');
        validatePassword(body.password);
        const passwordHash=await hashPassword(body.password),id=randomUUID(),now=Date.now();
        let result;
        try {
          [result]=await db.batch([
            db.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(id,email,name,passwordHash,body.role,now,actor.id,actor.email),
            db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'member.create',id,JSON.stringify({role:body.role}),now)
          ]);
        } catch(error) {
          if(await db.prepare('SELECT id FROM users WHERE email=?').bind(email).first()) throw new AuthError('無法建立帳號；此電子郵件可能已註冊',409);
          throw error;
        }
        if(!result.results.length) throw new AuthError('未授權',403);
        return reply(201,{id});
      }
      if(url.pathname === '/api/category') {
        if(body.id && !await db.prepare('SELECT id FROM course_categories WHERE id=?').bind(body.id).first()) throw new AuthError('分類不存在',404);
        return reply(200,await learning.saveCategory(actor,body,{requireActiveAdmin:true}));
      }
      if(url.pathname === '/api/course') {
        let selectedInstructor='';
        if(Object.hasOwn(body,'instructorId')) {
          if(typeof body.instructorId!=='string' || (body.instructorId!=='' && !/^[a-zA-Z0-9_-]{1,80}$/.test(body.instructorId)))throw new AuthError('講師帳號不正確');
          selectedInstructor=body.instructorId;
          if(selectedInstructor && !await db.prepare("SELECT id FROM users WHERE id=? AND role='instructor' AND active=1").bind(selectedInstructor).first())throw new AuthError('講師帳號不存在或未啟用',409);
        }
        if(body.id) {
          if(typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.id) || typeof body.categoryId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.categoryId)) throw new AuthError('識別碼格式不正確');
          const current=await db.prepare('SELECT id,data,category_id,published,featured,position,updated_at FROM courses WHERE id=?').bind(body.id).first();
          if(!current) throw new AuthError('課程不存在',404);
          if(typeof body.revision !== 'string' || body.revision !== await revision(current)) throw new AuthError('課程已變更，請重新整理後再編輯',409);
          if(!await db.prepare('SELECT id FROM course_categories WHERE id=?').bind(body.categoryId).first()) throw new AuthError('分類不存在',404);
          let validated;try{validated=validateCourse(body)}catch(error){throw new AuthError(error.message)}
          const details=body.details===undefined?{}:courseDetails(body.details);
          const existingData=JSON.parse(current.data),outline=updateOutline(body,existingData);
          const data={...existingData,...validated,...details,...outline,id:body.id};
          if(Array.isArray(data.courseUnits))data.lessons=data.courseUnits.length;
          if(body.confirmPricing!==undefined && typeof body.confirmPricing!=='boolean')throw new AuthError('價格確認格式不正確');
          if(existingData.pricingPending===true && validated.published && body.confirmPricing!==true)throw new AuthError('請先確認課程價格，才能上架');
          if(existingData.pricingPending===true && body.confirmPricing===true)data.pricingPending=false;
          if(Object.hasOwn(body,'instructorId')){if(selectedInstructor)data.instructorUserId=selectedInstructor;else delete data.instructorUserId}
          const [result]=await db.batch([
            db.prepare("UPDATE courses SET category_id=?,data=?,published=?,updated_at=? WHERE id=? AND data=? AND category_id=? AND published=? AND featured=? AND position=? AND updated_at=? AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) AND (?='' OR EXISTS (SELECT 1 FROM users WHERE id=? AND role='instructor' AND active=1)) RETURNING id").bind(body.categoryId,JSON.stringify(data),validated.published?1:0,Date.now(),body.id,current.data,current.category_id,current.published,current.featured,current.position,current.updated_at,actor.id,actor.email,selectedInstructor,selectedInstructor),
            db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'course.save',body.id,JSON.stringify({title:data.title,published:validated.published}),Date.now())
          ]);
          if(!result.results.length) await conflictOrDenied(db,actor,'課程已變更，請重新整理後再編輯');
          return reply(200,{id:body.id});
        }
        const details=body.details===undefined?{}:courseDetails(body.details),outline=updateOutline(Object.hasOwn(body,'outline')?body:{...body,outline:[]},{});
        return reply(200,await learning.saveCourse(actor,{...body,...details,...outline},{requireActiveAdmin:true,ownerId:selectedInstructor}));
      }
      if(typeof body.userId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.userId) || !['student','instructor'].includes(body.role) || !['student','instructor'].includes(body.expectedRole)) throw new AuthError('角色或識別碼不正確');
      const target=await db.prepare('SELECT id,role FROM users WHERE id=?').bind(body.userId).first();
      if(!target) throw new AuthError('找不到會員',404);
      if(target.id === actor.id || !['student','instructor'].includes(target.role)) throw new AuthError('無法變更此帳號',403);
      if(target.role !== body.expectedRole || body.expectedRole === body.role) throw new AuthError('會員角色已變更，請重新搜尋後再操作',409);
      const changeId=randomUUID(), now=Date.now();
      const [result]=await db.batch([
        db.prepare("UPDATE users SET role=? WHERE id=? AND role=? AND id<>? AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(body.role,body.userId,body.expectedRole,actor.id,actor.id,actor.email),
        db.prepare('INSERT INTO role_changes(id,user_id,previous_role,new_role,changed_at) SELECT ?,?,?,?,? WHERE changes()=1').bind(changeId,body.userId,body.expectedRole,body.role,now),
        db.prepare('DELETE FROM sessions WHERE user_id=? AND EXISTS (SELECT 1 FROM role_changes WHERE id=?)').bind(body.userId,changeId),
        db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM role_changes WHERE id=?)').bind(randomUUID(),actor.id,'member.role',body.userId,JSON.stringify({from:body.expectedRole,to:body.role}),now,changeId)
      ]);
      if(!result.results.length) await conflictOrDenied(db,actor,'會員角色已變更，請重新搜尋後再操作');
      return reply(200,{ok:true});
    }
    // Unknown objects, methods and entitlement operations are denied.
    return reply(404,{error:'找不到此服務'});
  } catch (error) {
    if (error instanceof AuthError) return reply(error.status,{error:error.message});
    return reply(403,{error:'未授權或服務無法使用'});
  }
}
export default {fetch:isolatedAdmin};
