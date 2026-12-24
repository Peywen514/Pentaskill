// Dedicated synthetic-data preview. No video upload or legacy management routes.
import {D1AuthStore} from './d1-store.mjs';
import {LearningStore} from './learning-store.mjs';
import {AuthError} from './auth-core.mjs';
import {createCoachingQuote,revokeCoachingQuote,listCoachingQuotes} from './coaching-quotes.mjs';
import {adminFinance,addFinanceRecord,voidFinanceRecord,reconcileRecordedShare} from './finance-store.mjs';
import {quotePanel,quoteJs} from './coaching-quote-ui.mjs';
import {financePanelClear as financePanel,financeJsClear as financeJs} from './finance-ui.mjs';
import {listAdminCoachingBookings,listAdminCoachingBookingPage,listAdminCoachingCalendar,listAdminCoachingSlots,listCoachingNotifications,markCoachingNotificationRead,setCoachingSlot,completeCoaching,refundCoaching} from './coaching-bookings.mjs';
import {coachingAdminPanel,coachingAdminJs} from './coaching-admin-ui.mjs';
import {renderCoachingCalendar} from '../src/coaching-calendar.js';
import {listCoachingEmailStatus} from './coaching-email.mjs';
import {listCoachingRequests,listCoachingRequestPage,listAdminCoachingRequestView,getAdminCoachingRequest,assignCoachingRequest,confirmCoachingRequest} from './coaching-requests.mjs';
import {coachingRequestPagedJs} from './coaching-request-paged-ui.mjs';
import {listRequestCourseSources} from './coaching-course-sources.mjs';
import {changeCoachingInstructor,listInstructorChangeNotices,markInstructorChangeNoticeRead} from './coaching-instructor-changes.mjs';
import {listChangeEmailStatus} from './coaching-change-email.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const collapsiblePanel=(panel,title)=>panel.replace('<h2>'+title+'</h2>','<details class="admin-category"><summary><h2>'+title+'</h2></summary>').replace('</section><script','</details></section><script');
const html=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>精五門隔離後台</title><style>body{font:16px system-ui;background:#f5f4f8;color:#242239;margin:0}header{background:#242039;color:white;padding:22px}main{max-width:1150px;margin:auto;padding:20px}section{background:white;border:1px solid #e0dfea;border-radius:12px;margin:20px 0;padding:20px}label{display:grid;gap:5px}form{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;align-items:end;margin:15px 0}input,select,textarea,button{font:inherit;padding:9px;border:1px solid #c7c5d3;border-radius:6px}button{background:#463d77;color:white;cursor:pointer}button:disabled{opacity:.5}output{display:block;color:#524477}.notice{background:#fff2c5;padding:14px}.pager,.toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}table{width:100%;border-collapse:collapse}th,td{padding:10px;border-bottom:1px solid #eee;text-align:left}.table-wrap{overflow:auto}.muted{color:#605e70}</style></head><body><header><h1>精五門隔離管理預覽</h1></header><main><div class="notice">僅供測試，請使用虛構資料；付款及實際發薪尚未啟用。</div>${collapsiblePanel(quotePanel,'專屬陪跑報價')}${collapsiblePanel(financePanel,'薪資與月度統計')}</main></body></html>`;
function siteOrigin(value){try{const u=new URL(value);return u.protocol==='https:'&&u.origin===value?u.origin:null}catch{return null}}
const layoutCss=`
*,*::before,*::after{box-sizing:border-box}
main,section,form,label,output{min-width:0}
.admin-category>summary,.admin-subsection>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:12px;min-height:44px;color:#322a59}
.admin-category>summary::-webkit-details-marker,.admin-subsection>summary::-webkit-details-marker{display:none}
.admin-category>summary::before,.admin-subsection>summary::before{content:'▸';font-size:1.1rem;flex:none}
.admin-category[open]>summary::before,.admin-subsection[open]>summary::before{content:'▾'}
.admin-category>summary h2,.admin-subsection>summary h3{display:inline;margin:0;overflow-wrap:anywhere}
.admin-category>summary:focus-visible,.admin-subsection>summary:focus-visible{outline:3px solid #6052a4;outline-offset:4px;border-radius:4px}
.admin-subsection{border-top:1px solid #e0dfea;margin-top:12px;padding-top:8px}
form{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px 18px;align-items:end}
form label{min-width:0;align-self:end;overflow-wrap:anywhere}
form input,form select,form textarea{display:block;width:100%;min-width:0;max-width:100%}
form textarea{min-height:70px;resize:vertical}
form button{min-width:0;max-width:100%;min-height:43px}
form output{grid-column:1/-1;overflow-wrap:anywhere}
#quote-list article{overflow-wrap:anywhere}
#quote-list article button{margin:4px 6px 0 0}
@media(max-width:850px){form{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:520px){main{padding:12px}section{padding:16px}form{grid-template-columns:minmax(0,1fr)}form button{width:100%}}
`;
async function parseBody(request,origin){
  if(request.headers.get('Origin')!==origin||request.headers.get('X-PentaSkill-Client')!=='admin'||(request.headers.has('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin'))throw new AuthError('請從測試後台操作',403);
  if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type')??''))throw new AuthError('請使用 JSON 格式',415);
  const reader=request.body?.getReader(),chunks=[];let n=0;if(reader)for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>32768){await reader.cancel();throw new AuthError('資料過大',413)}chunks.push(value)}
  const bytes=new Uint8Array(n);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}let body;try{body=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new AuthError('資料格式不正確')}if(!body||typeof body!=='object'||Array.isArray(body))throw new AuthError('資料格式不正確');return body;
}
export async function previewAdmin(request,env,ctx){
  try{
    if(!env.DB||!env.ADMIN_EMAIL||!env.ADMIN_ACCESS_AUD||!env.ADMIN_ORIGIN||!ctx?.access)throw new AuthError('未授權',403);
    const audiences=Array.isArray(ctx.access.aud)?ctx.access.aud:[ctx.access.aud];if(!audiences.includes(env.ADMIN_ACCESS_AUD))throw new AuthError('未授權',403);
    const identity=await ctx.access.getIdentity(),email=typeof identity?.email==='string'?identity.email.trim().toLowerCase():'';
    if(email!==env.ADMIN_EMAIL.trim().toLowerCase())throw new AuthError('未授權',403);
    const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
    const actor=await db.prepare("SELECT id,email,name,role,active FROM users WHERE email=? AND role='admin' AND active=1").bind(email).first();if(!actor)throw new AuthError('未授權',403);
    const url=new URL(request.url);if(url.origin!==env.ADMIN_ORIGIN)throw new AuthError('未授權',403);
    if(request.method==='GET'){
      if(url.pathname==='/'){let page=html.replace('</style>',layoutCss+'</style>');if(env.CLOUD_PREVIEW==='true'&&env.COACHING_BOOKINGS_ENABLED==='true')page=page.replace('</main>',coachingAdminPanel+'<script src="/coaching-request-admin-ui.js" defer></script></main>');return new Response(page,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})}
      if(url.pathname==='/coaching-request-admin-ui.js'&&env.CLOUD_PREVIEW==='true'&&env.COACHING_REQUESTS_ENABLED==='true')return new Response(env.COACHING_INSTRUCTOR_CHANGE_ENABLED==='true'?coachingRequestPagedJs.replace('const changeEnabled=false;','const changeEnabled=true;'):coachingRequestPagedJs,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
      if(url.pathname==='/coaching-admin-ui.js'&&env.CLOUD_PREVIEW==='true'&&env.COACHING_BOOKINGS_ENABLED==='true')return new Response(coachingAdminJs,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
      if(url.pathname==='/coaching-calendar.js'&&env.CLOUD_PREVIEW==='true'&&env.COACHING_BOOKINGS_ENABLED==='true')return new Response('export '+renderCoachingCalendar.toString(),{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
      if(url.pathname==='/coaching-quote-ui.js'||url.pathname==='/finance-ui.js')return new Response(url.pathname==='/coaching-quote-ui.js'?quoteJs:financeJs,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
      if(url.pathname==='/api/members')return json(200,await new D1AuthStore(db).listMembers({search:url.searchParams.get('search')??'',page:url.searchParams.get('page')??1}));
      if(url.pathname==='/api/catalog')return json(200,await new LearningStore(db).catalog(true));
      if(url.pathname==='/api/coaching-quote/list')return json(200,{...await listCoachingQuotes(db,Number(url.searchParams.get('page')??1)),siteOrigin:siteOrigin(env.QUOTE_SITE_ORIGIN)});
      if(url.pathname==='/api/finance')return json(200,await adminFinance(db,url.searchParams.get('month')));
      if(url.pathname==='/api/coaching/bookings'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);return json(200,await listAdminCoachingBookings(db,env.COACHING_REQUESTS_ENABLED==='true'));}
      if(url.pathname==='/api/coaching/bookings-page'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);return json(200,await listAdminCoachingBookingPage(db,url.searchParams,env.COACHING_REQUESTS_ENABLED==='true'));}
      if(url.pathname==='/api/coaching/calendar'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教行事曆尚未開放',503);if(url.searchParams.getAll('month').length!==1)throw new AuthError('月份格式不正確');return json(200,await listAdminCoachingCalendar(db,url.searchParams.get('month')));}
      if(url.pathname==='/api/coaching/requests'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await listCoachingRequests(db));}
      if(url.pathname==='/api/coaching/requests-page'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await listCoachingRequestPage(db,null,url.searchParams));}
      if(url.pathname==='/api/coaching/requests-view'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await listAdminCoachingRequestView(db,url.searchParams));}
      if(url.pathname==='/api/coaching/request'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await getAdminCoachingRequest(db,url.searchParams.get('id')));}
      if(url.pathname==='/api/coaching/request-course-sources'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await listRequestCourseSources(db,url.searchParams.get('id')));}
      if(url.pathname==='/api/coaching/instructor-changes'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true')throw new AuthError('更換講師功能尚未開放',503);return json(200,await listInstructorChangeNotices(db,actor));}
      if(url.pathname==='/api/coaching/instructor-change-email-status'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true')throw new AuthError('更換講師功能尚未開放',503);return json(200,await listChangeEmailStatus(db));}
      if(url.pathname==='/api/coaching/slots'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);return json(200,await listAdminCoachingSlots(db));}
      if(url.pathname==='/api/coaching/notifications'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);return json(200,await listCoachingNotifications(db,actor));}
      if(url.pathname==='/api/coaching/email-status'){if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);return json(200,await listCoachingEmailStatus(db,env.COACHING_EMAIL_ENABLED==='true'&&typeof env.EMAIL?.send==='function'));}
      if(url.pathname==='/api/finance/people'){const rows=await db.prepare('SELECT id,name,role,active FROM users ORDER BY name,id LIMIT 1001').all();if(rows.results.length>1000)throw new AuthError('帳號數量過多',503);return json(200,{people:rows.results.map(r=>({id:r.id,name:r.name,role:r.role,active:!!r.active}))});}
    }
    const paths=['/api/coaching-quote/create','/api/coaching-quote/revoke','/api/finance/record','/api/finance/void','/api/finance/share/reconcile','/api/coaching/slot','/api/coaching/complete','/api/coaching/refund','/api/coaching/notification-read'];
    if(request.method!=='POST'||!(paths.includes(url.pathname)||['/api/coaching/request-assign','/api/coaching/request-confirm','/api/coaching/instructor-change','/api/coaching/instructor-change-read'].includes(url.pathname)))return json(404,{error:'找不到這個服務'});
    const body=await parseBody(request,env.ADMIN_ORIGIN);
    if(url.pathname.startsWith('/api/coaching/')){
      if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true')throw new AuthError('個教預約尚未開放',503);
      if(url.pathname==='/api/coaching/request-assign'){if(env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await assignCoachingRequest(db,actor,body));}
      if(url.pathname==='/api/coaching/request-confirm'){if(env.COACHING_REQUESTS_ENABLED!=='true')throw new AuthError('個教時間意願尚未開放',503);return json(200,await confirmCoachingRequest(db,actor,body));}
      if(url.pathname==='/api/coaching/instructor-change'){if(env.COACHING_REQUESTS_ENABLED!=='true'||env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true')throw new AuthError('更換講師功能尚未開放',503);return json(200,await changeCoachingInstructor(db,actor,body));}
      if(url.pathname==='/api/coaching/instructor-change-read'){if(env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true')throw new AuthError('更換講師功能尚未開放',503);return json(200,await markInstructorChangeNoticeRead(db,actor,body.id));}
      if(url.pathname==='/api/coaching/slot')return json(200,await setCoachingSlot(db,actor,body));
      if(url.pathname==='/api/coaching/complete')return json(200,await completeCoaching(db,actor,body,Date.now(),env.COACHING_REQUESTS_ENABLED==='true'));
      if(url.pathname==='/api/coaching/notification-read')return json(200,await markCoachingNotificationRead(db,actor,body.id));
      return json(200,await refundCoaching(db,actor,body));
    }
    if(url.pathname==='/api/coaching-quote/create')return json(200,{...await createCoachingQuote(db,actor,body),siteOrigin:siteOrigin(env.QUOTE_SITE_ORIGIN)});
    if(url.pathname==='/api/coaching-quote/revoke')return json(200,await revokeCoachingQuote(db,actor,body.id));
    if(url.pathname==='/api/finance/record')return json(200,await addFinanceRecord(db,actor,body));
    if(url.pathname==='/api/finance/void')return json(200,await voidFinanceRecord(db,actor,body));
    return json(200,await reconcileRecordedShare(db,actor,body));
  }catch(error){if(!(error instanceof AuthError))console.error('[preview-admin]',error.name);return json(error instanceof AuthError?error.status:500,{error:error instanceof AuthError?error.message:'服務暫時無法處理'});}
}
export default {fetch:previewAdmin};
