// Experimental single Worker: Access context and the data boundary stay together.
// Never bind this prototype to production data before separate security review.
import { D1AuthStore } from './d1-store.mjs';
import { LearningStore } from './learning-store.mjs';
import { AuthError } from './auth-core.mjs';
import { html, js } from './admin-isolated-ui.mjs';
import { validateCourse } from '../src/domain.js';

const headers = {'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'};
const reply = (status, value) => new Response(JSON.stringify(value), {status, headers});
const writeRoutes = new Set(['/api/category','/api/course','/api/role']);

async function readWriteBody(request, env, url) {
  if (!env.ADMIN_ORIGIN || url.origin !== env.ADMIN_ORIGIN || request.headers.get('Origin') !== env.ADMIN_ORIGIN || request.headers.get('X-PentaSkill-Client') !== 'admin' || (request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')) throw new AuthError('請從測試後台操作',403);
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type') ?? '')) throw new AuthError('請使用 JSON 格式',415);
  const reader=request.body?.getReader(),chunks=[];let size=0;
  if (reader) for (;;) {const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw new AuthError('資料過大',413)}chunks.push(value)}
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
    if (!email || email !== env.ADMIN_EMAIL.trim().toLowerCase()) return reply(403,{error:'未授權'});
    const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
    const actor = await db.prepare('SELECT id,email,role,active FROM users WHERE email=?').bind(email).first();
    if (!actor || actor.active !== 1 || actor.role !== 'admin') return reply(403,{error:'未授權'});
    const url = new URL(request.url);
    const store = new D1AuthStore(db), learning = new LearningStore(db);
    if (request.method === 'GET' && url.pathname === '/') return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'}});
    if (request.method === 'GET' && url.pathname === '/admin-ui.js') return new Response(js,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if (request.method === 'GET' && url.pathname === '/api/members') return reply(200,await store.listMembers({search:url.searchParams.get('search')??'',role:url.searchParams.get('role')??'',page:url.searchParams.get('page')??1}));
    if (request.method === 'GET' && url.pathname === '/api/catalog') return reply(200,await learning.catalog(true));
    if(request.method === 'POST' && writeRoutes.has(url.pathname)) {
      const body=await readWriteBody(request,env,url);
      if(url.pathname === '/api/category') {
        if(body.id && !await db.prepare('SELECT id FROM course_categories WHERE id=?').bind(body.id).first()) throw new AuthError('分類不存在',404);
        return reply(200,await learning.saveCategory(actor,body));
      }
      if(url.pathname === '/api/course') {
        if(body.id) {
          if(typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.id) || typeof body.categoryId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.categoryId)) throw new AuthError('識別碼格式不正確');
          const current=await db.prepare('SELECT id,data FROM courses WHERE id=?').bind(body.id).first();
          if(!current) throw new AuthError('課程不存在',404);
          if(!await db.prepare('SELECT id FROM course_categories WHERE id=?').bind(body.categoryId).first()) throw new AuthError('分類不存在',404);
          let validated;try{validated=validateCourse(body)}catch(error){throw new AuthError(error.message)}
          const data={...JSON.parse(current.data),...validated,id:body.id};
          await db.batch([db.prepare('UPDATE courses SET category_id=?,data=?,published=?,updated_at=? WHERE id=?').bind(body.categoryId,JSON.stringify(data),validated.published?1:0,Date.now(),body.id),learning.audit(actor,'course.save',body.id,{title:data.title,published:validated.published})]);
          return reply(200,{id:body.id});
        }
        return reply(200,await learning.saveCourse(actor,body));
      }
      if(typeof body.userId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.userId) || !['student','instructor'].includes(body.role)) throw new AuthError('角色或識別碼不正確');
      const target=await db.prepare('SELECT id,role FROM users WHERE id=?').bind(body.userId).first();
      if(!target) throw new AuthError('找不到會員',404);
      if(target.id === actor.id || !['student','instructor'].includes(target.role)) throw new AuthError('無法變更此帳號',403);
      await learning.changeRole(actor,body);return reply(200,{ok:true});
    }
    // Unknown objects, methods and entitlement operations are denied.
    return reply(404,{error:'找不到此服務'});
  } catch (error) {
    if (error instanceof AuthError) return reply(error.status,{error:error.message});
    return reply(403,{error:'未授權或服務無法使用'});
  }
}
export default {fetch:isolatedAdmin};
