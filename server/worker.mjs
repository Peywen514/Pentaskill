import { D1AuthStore } from './d1-store.mjs';
import { AuthError, sessionToken, sessionCookie } from './auth-core.mjs';
import { LearningStore } from './learning-store.mjs';
import { createCheckout, acceptNotification } from './ecpay.mjs';
import { authorizeVideo, courseVideoDuration, courseVideoOutline } from './course-video.mjs';
import { submitConsultation } from './consultation.mjs';
import { ownSalary } from './finance-store.mjs';
import { getCoachingQuote } from './coaching-quotes.mjs';
import { getOwnCoachingCredits } from './coaching-credits.mjs';
import { createQuoteTestCheckout,acceptQuoteTestNotification } from './quote-test-payment.mjs';
import {getCloudCart,updateCloudCart} from './cloud-cart.mjs';
import {listCoachingSlots,listOwnCoachingBookings,listOwnCoachingBookingPage,listInstructorCoachingBookings,listInstructorCoachingTimeIssues,listPersonalCoachingCalendar,listCoachingNotifications,markCoachingNotificationRead,reserveCoaching,cancelCoaching} from './coaching-bookings.mjs';
import {processCoachingEmails} from './coaching-email.mjs';
import {createCoachingRequest,listCoachingRequests,listCoachingRequestPage,listCoachingRequestsByTime} from './coaching-requests.mjs';
import {listInstructorChangeNotices,markInstructorChangeNoticeRead} from './coaching-instructor-changes.mjs';

export const securityHeaders = {
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src https://interactive-examples.mdn.mozilla.net; frame-src https://*.cloudflarestream.com; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://payment-stage.ecpay.com.tw"
};

export async function workerApi(request,store,env={}) {
  const url=new URL(request.url), origin=url.origin, secure=url.protocol==='https:';
  const token=sessionToken({headers:{cookie:request.headers.get('Cookie')??''}},secure);
  const json=(status,data,headers={})=>new Response(JSON.stringify(data),{status,headers:{...securityHeaders,'Content-Type':'application/json; charset=utf-8',...headers}});
  const quotePayments=env.CLOUD_PREVIEW==='true'&&env.QUOTE_TEST_PAYMENTS_ENABLED==='true'&&env.ECPAY_MODE==='stage';
  const learning=new LearningStore(store.db,{quotePayments});
  try {
    // Opt-in cutover switch; absent by default. Deny the entire legacy namespace.
    if(env.LEGACY_ADMIN_DISABLED==='true' && (url.pathname==='/api/admin' || url.pathname.startsWith('/api/admin/'))) return json(404,{error:'找不到這個服務'});
    if(request.method==='POST' && ['/api/payments/ecpay/notify','/api/payments/ecpay/quote-notify'].includes(url.pathname)){
      if(url.pathname.endsWith('/quote-notify')&&!quotePayments)throw new AuthError('付款功能尚未開放',503);
      if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/x-www-form-urlencoded'))throw new AuthError('付款通知格式不正確',415);
      const reader=request.body?.getReader(),chunks=[];let size=0;if(reader)for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw new AuthError('付款通知過大',413)}chunks.push(value)}
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}const entries=new URLSearchParams(new TextDecoder().decode(bytes)),params={};for(const [k,v] of entries){if(Object.hasOwn(params,k)||k==='__proto__'||k==='constructor')throw new AuthError('付款通知格式不正確');params[k]=v}
      if(url.pathname.endsWith('/quote-notify'))await acceptQuoteTestNotification(store.db,params,env);else await acceptNotification(store.db,params,env);return new Response('1|OK',{status:200,headers:{...securityHeaders,'Content-Type':'text/plain; charset=utf-8'}});
    }
    if(request.method==='GET' && url.pathname==='/api/auth/session') return json(200,{user:await store.userFromToken(token)});
    if(request.method==='GET' && url.pathname==='/api/workspace') {const user=await store.requireRole(token,['student','instructor','admin']);return json(200,{user,bookings:[],bookingSyncEnabled:false,workspace:user.role});}
    if(request.method==='GET' && url.pathname==='/api/admin/status') {await store.requireRole(token,['admin']);return json(200,{access:'admin',coursePersistenceEnabled:false,memberStorage:'cloudflare-d1'});}
    if(request.method==='GET' && url.pathname==='/api/instructor/status') {await store.requireRole(token,['instructor','admin']);return json(200,{access:'instructor',bookings:[],bookingSyncEnabled:false});}
    if(request.method==='GET' && url.pathname==='/api/admin/members') {
      await store.requireRole(token,['admin']);
      return json(200,await store.listMembers({search:url.searchParams.get('search')??'',role:url.searchParams.get('role')??'',page:url.searchParams.get('page')??1}));
    }
    if(request.method==='GET' && url.pathname==='/api/catalog') return json(200,await learning.catalog());
    if(request.method==='GET' && url.pathname==='/api/payments/status'){const configured=env.ECPAY_MODE==='stage'&&Boolean(env.ECPAY_MERCHANT_ID&&env.ECPAY_HASH_KEY&&env.ECPAY_HASH_IV&&env.ECPAY_SITE_ORIGIN);return json(200,{stageAvailable:configured,quoteStageAvailable:quotePayments&&configured});}
    if(request.method==='GET' && url.pathname==='/api/coaching-quote'){
      if(env.COACHING_QUOTES_ENABLED!=='true')throw new AuthError('專屬報價尚未開放',503);
      const user=await store.requireRole(token,['student','instructor','admin']);
      return json(200,await getCoachingQuote(store.db,user,url.searchParams.get('id')));
    }
    if(request.method==='GET' && url.pathname==='/api/admin/catalog'){await store.requireRole(token,['admin']);return json(200,await learning.catalog(true));}
    if(request.method==='GET' && url.pathname==='/api/learning'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await learning.progress(user));}
    if(request.method==='GET' && url.pathname==='/api/my-courses'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,{courses:await learning.myCourses(user)});}
    if(request.method==='GET' && url.pathname==='/api/cart'){if(env.CLOUD_PREVIEW!=='true'||env.CLOUD_CART_ENABLED!=='true')throw new AuthError('購物車同步尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await getCloudCart(store.db,user));}
    if(request.method==='GET' && url.pathname==='/api/coaching/requests'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await listCoachingRequests(store.db,user.id));}
    if(request.method==='GET' && url.pathname==='/api/coaching/requests-page'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await listCoachingRequestPage(store.db,user.id,url.searchParams));}
    if(request.method==='GET' && url.pathname==='/api/coaching/requests-by-time'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await listCoachingRequestsByTime(store.db,user.id,url.searchParams));}
    if(request.method==='GET' && url.pathname==='/api/coaching/bookings-by-time'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await listOwnCoachingBookingPage(store.db,user,url.searchParams));}
    if(request.method==='GET' && url.pathname==='/api/instructor/coaching/time-issues'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('時間待核對清單尚未開放',503);const user=await store.requireRole(token,['instructor']);return json(200,await listInstructorCoachingTimeIssues(store.db,user,url.searchParams));}
    if(request.method==='GET' && url.pathname==='/api/coaching/instructor-changes'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true')throw new AuthError('更換講師功能尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await listInstructorChangeNotices(store.db,user));}
    if(request.method==='GET' && ['/api/coaching/calendar','/api/instructor/coaching/calendar'].includes(url.pathname)){
      if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教行事曆尚未開放',503);if(url.searchParams.getAll('month').length!==1)throw new AuthError('月份格式不正確');const instructor=url.pathname.startsWith('/api/instructor/'),user=await store.requireRole(token,instructor?['instructor']:['student','instructor','admin']);return json(200,await listPersonalCoachingCalendar(store.db,user,url.searchParams.get('month'),instructor?'instructor':'student'));
    }
    if(request.method==='GET' && ['/api/coaching/slots','/api/coaching/bookings'].includes(url.pathname)){
      if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);
      const user=await store.requireRole(token,['student','instructor','admin']);return json(200,url.pathname.endsWith('/slots')?await listCoachingSlots(store.db):await listOwnCoachingBookings(store.db,user,env.COACHING_REQUESTS_ENABLED==='true'));
    }
    if(request.method==='GET' && ['/api/instructor/coaching/bookings','/api/instructor/coaching/notifications'].includes(url.pathname)){
      if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教功能尚未開放',503);
      const user=await store.requireRole(token,['instructor']);return json(200,url.pathname.endsWith('/bookings')?await listInstructorCoachingBookings(store.db,user,env.COACHING_REQUESTS_ENABLED==='true'):await listCoachingNotifications(store.db,user));
    }
    if(request.method==='GET' && url.pathname==='/api/coaching-credits'){
      if(env.COACHING_CREDITS_ENABLED!=='true')throw new AuthError('個教額度尚未開放',503);
      const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await getOwnCoachingCredits(store.db,user));
    }
    if(request.method==='GET' && url.pathname==='/api/finance/my-salary'){
      if(env.FINANCE_ENABLED!=='true')throw new AuthError('薪資功能尚未開放',503);
      const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await ownSalary(store.db,user,url.searchParams.get('month')));
    }
    if(request.method==='GET' && url.pathname==='/api/payments/orders'){
      const user=await store.requireRole(token,['student','instructor','admin']);
      if(env.ECPAY_MODE!=='stage')throw new AuthError('付款功能尚未開放',503);
      const rows=await store.db.prepare(`SELECT o.course_title,o.amount,o.status,o.created_at,
        EXISTS(SELECT 1 FROM payment_entitlements e WHERE e.user_id=o.user_id AND e.course_id=o.course_id AND e.revoked_at IS NULL) OR
        EXISTS(SELECT 1 FROM course_entitlements e WHERE e.user_id=o.user_id AND e.course_id=o.course_id AND e.revoked_at IS NULL) AS active
        FROM payment_orders o WHERE o.user_id=? ORDER BY o.created_at DESC,o.merchant_trade_no DESC LIMIT 50`).bind(user.id).all();
      const quoteRows=quotePayments?await store.db.prepare(`SELECT o.course_title,o.credits,o.amount,o.status,o.accepted_at AS created_at,
        CASE WHEN o.status='paid' THEN 1 ELSE 0 END AS active FROM quote_test_orders o WHERE o.user_id=? ORDER BY o.accepted_at DESC LIMIT 50`).bind(user.id).all():{results:[]};
      const orders=[...rows.results.map(row=>({title:row.course_title,amount:row.amount,status:row.status,active:!!row.active,createdAt:row.created_at})),...quoteRows.results.map(row=>({type:'quote',title:row.course_title||'專屬個教方案',amount:row.amount,status:row.status,active:!!row.active,createdAt:row.created_at}))].sort((a,b)=>b.createdAt-a.createdAt).slice(0,50);
      return json(200,{orders});
    }
    if(request.method==='GET' && url.pathname==='/api/favorites'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,{favorites:await learning.favorites(user)});}
    const actions=['/api/auth/register','/api/auth/login','/api/auth/logout','/api/admin/category','/api/admin/course','/api/admin/role','/api/learning/assessment','/api/learning/quest','/api/payments/ecpay/checkout','/api/payments/ecpay/quote-checkout','/api/favorites','/api/cart','/api/coaching/reserve','/api/coaching/cancel','/api/instructor/coaching/notification-read','/api/course-video','/api/course-video/outline','/api/course-video/duration','/api/consultation'];
    if(request.method!=='POST' || !(actions.includes(url.pathname)||['/api/coaching/requests','/api/coaching/instructor-change-read'].includes(url.pathname))) return json(404,{error:'找不到這個服務'});
    if(request.headers.get('Origin')!==origin || request.headers.get('X-PentaSkill-Client')!=='web' || (request.headers.has('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin')) throw new AuthError('請從本站操作',403);
    if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new AuthError('請使用 JSON 格式',415);
    if(Number(request.headers.get('Content-Length')??0)>8192) throw new AuthError('資料超過允許大小',413);
    const reader=request.body?.getReader(),chunks=[];let size=0;
    if(reader) {for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw new AuthError('資料超過允許大小',413);}chunks.push(value);}}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    let body;try{body=JSON.parse(new TextDecoder().decode(bytes));}catch{throw new AuthError('資料格式不正確');}
    if(!body||typeof body!=='object'||Array.isArray(body))throw new AuthError('資料格式不正確');
    if(url.pathname==='/api/consultation'){await store.limit('consultation-ip:'+(request.headers.get('CF-Connecting-IP')??'local'),5);return json(200,await submitConsultation(body,env));}
    if(url.pathname==='/api/course-video'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await authorizeVideo(store.db,user,body.courseId,body.chapterId,env));}
    if(url.pathname==='/api/course-video/outline'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await courseVideoOutline(store.db,user,body.courseId,env));}
    if(url.pathname==='/api/course-video/duration'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await courseVideoDuration(store.db,user,body.courseId,env));}
    if(url.pathname==='/api/payments/ecpay/checkout'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await createCheckout(store.db,user,body.courseId,env,body.termsVersion));}
    if(url.pathname==='/api/payments/ecpay/quote-checkout'){if(!quotePayments)throw new AuthError('報價測試付款尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await createQuoteTestCheckout(store.db,user,body.quoteId,env,body.termsVersion));}
    if(url.pathname==='/api/favorites'){const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await learning.setFavorite(user,body.courseId,body.selected));}
    if(url.pathname==='/api/cart'){if(env.CLOUD_PREVIEW!=='true'||env.CLOUD_CART_ENABLED!=='true')throw new AuthError('購物車同步尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await updateCloudCart(store.db,user,body));}
    if(url.pathname==='/api/coaching/requests'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await createCoachingRequest(store.db,user,body));}
    if(url.pathname==='/api/coaching/instructor-change-read'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true')throw new AuthError('更換講師功能尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);return json(200,await markInstructorChangeNoticeRead(store.db,user,body.id));}
    if(['/api/coaching/reserve','/api/coaching/cancel'].includes(url.pathname)){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);const user=await store.requireRole(token,['student','instructor','admin']);if(url.pathname==='/api/coaching/reserve'&&env.COACHING_REQUESTS_ENABLED==='true')throw new AuthError('請先提交個教時間意願，由管理員安排',409);return json(200,url.pathname.endsWith('/reserve')?await reserveCoaching(store.db,user,body):await cancelCoaching(store.db,user,body.id));}
    if(url.pathname==='/api/instructor/coaching/notification-read'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教功能尚未開放',503);const user=await store.requireRole(token,['instructor']);return json(200,await markCoachingNotificationRead(store.db,user,body.id));}
    if(url.pathname.startsWith('/api/admin/')){const user=await store.requireRole(token,['admin']);if(url.pathname==='/api/admin/category')return json(200,await learning.saveCategory(user,body));if(url.pathname==='/api/admin/course')return json(200,await learning.saveCourse(user,body));if(url.pathname==='/api/admin/role'){await learning.changeRole(user,body);return json(200,{ok:true});}}
    if(url.pathname.startsWith('/api/learning/')){const user=await store.requireRole(token,['student','instructor','admin']);if(url.pathname==='/api/learning/assessment')return json(200,await learning.assessment(user,body.answers));if(url.pathname==='/api/learning/quest')return json(200,await learning.quest(user,body.stage,body.answer));}
    if(url.pathname==='/api/auth/logout'){await store.logout(token);return json(200,{user:null},{'Set-Cookie':sessionCookie('',secure,true)});}
    const ip=request.headers.get('CF-Connecting-IP')??'local';let user;
    if(url.pathname==='/api/auth/register') {await store.limit(`register-ip:${ip}`,5);user=await store.createUser({email:body.email,password:body.password,name:body.name},'student');}
    else user=await store.login(body,ip);
    await store.logout(token);const fresh=await store.createSession(user.id);
    return json(url.pathname.endsWith('register')?201:200,{user},{'Set-Cookie':sessionCookie(fresh,secure)});
  }catch(error){if(!(error instanceof AuthError))console.error('[api]',error.code??error.name);return json(error instanceof AuthError?error.status:500,{error:error instanceof AuthError?error.message:'服務暫時無法處理，請稍後再試'});}
}

export default {
  async scheduled(controller,env,ctx){
    if(env.CLOUD_PREVIEW!=='true'||env.COACHING_EMAIL_ENABLED!=='true'||!env.DB)return;
    const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
    ctx.waitUntil(processCoachingEmails(db,env));
  },
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/')){
      if(env.MIGRATION_PENDING==='true')return new Response(JSON.stringify({error:'會員資料搬移中，請稍後再試'}),{status:503,headers:{...securityHeaders,'Content-Type':'application/json'}});
      if(!env.DB)return new Response(JSON.stringify({error:'資料服務尚未設定'}),{status:503,headers:{...securityHeaders,'Content-Type':'application/json'}});
      const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
      return workerApi(request,new D1AuthStore(db),env);
    }
    if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{...securityHeaders,Allow:'GET, HEAD'}});
    let path;try{path=decodeURIComponent(url.pathname);}catch{return new Response('Not found',{status:404,headers:securityHeaders});}
    if(!(path==='/'||path==='/index.html'||path.startsWith('/src/')||path.startsWith('/assets/'))||path.includes('\\')||path.split('/').some(p=>p.startsWith('.')))return new Response('Not found',{status:404,headers:securityHeaders});
    const result=await env.ASSETS.fetch(request),headers=new Headers(result.headers);
    for(const [key,value]of Object.entries(securityHeaders))headers.set(key,value);
    if(env.CLOUD_PREVIEW==='true' && request.method==='GET' && (path==='/'||path==='/index.html') && result.ok){
      const html=await result.text();headers.delete('Content-Length');
      return new Response(html.replace('<body>','<body><div style="background:#fff2c5;color:#392d17;padding:10px;text-align:center;font:15px system-ui">雲端隔離測試：請使用虛構資料，不會正式付款或發薪。</div>'),{status:result.status,headers});
    }
    return new Response(result.body,{status:result.status,headers});
  }
};
