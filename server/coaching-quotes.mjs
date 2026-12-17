import {randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';

const idOk = value => typeof value==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const quoteIdOk = value => typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export async function listCoachingQuotes(db,page=1,now=Date.now()) {
  if(!Number.isInteger(page)||page<1||page>10000)throw new AuthError('頁碼不正確');
  const rows=await db.prepare(`SELECT q.id,q.course_title,q.credits,q.amount,q.expires_at,q.revoked_at,q.created_at,u.name AS user_name,u.email AS user_email
    FROM coaching_quotes q JOIN users u ON u.id=q.user_id ORDER BY q.created_at DESC,q.id DESC LIMIT 51 OFFSET ?`).bind((page-1)*50).all();
  return {page,hasMore:rows.results.length>50,quotes:rows.results.slice(0,50).map(row=>({id:row.id,userName:row.user_name,userEmail:row.user_email,courseTitle:row.course_title,credits:row.credits,amount:row.amount,expiresAt:row.expires_at,createdAt:row.created_at,status:row.revoked_at!==null?'revoked':row.expires_at<=now?'expired':'active'}))};
}
export async function createCoachingQuote(db,actor,body,now=Date.now()) {
  if(!idOk(body.userId)||(body.courseId!==null&&!idOk(body.courseId))||typeof body.description!=='string'||!body.description.trim()||body.description.trim().length>2000||!Number.isSafeInteger(body.amount)||body.amount<1||body.amount>9999999||!Number.isSafeInteger(body.credits)||body.credits<0||body.credits>1000||(!body.courseId&&!body.credits)||!Number.isSafeInteger(body.expiresAt)||body.expiresAt<=now||body.expiresAt>now+366*86400000)throw new AuthError('報價內容、金額、堂數或效期不正確');
  const id=randomUUID(),description=body.description.trim();
  const [created]=await db.batch([
    db.prepare(`INSERT INTO coaching_quotes(id,user_id,course_id,course_title,description,amount,credits,expires_at,created_by,created_at)
      SELECT ?,u.id,c.id,json_extract(c.data,'$.title'),?,?,?,?,?,? FROM users u LEFT JOIN courses c ON c.id=? AND c.published=1
      WHERE u.id=? AND u.active=1 AND (? IS NULL OR c.id IS NOT NULL) AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id`)
      .bind(id,description,body.amount,body.credits,body.expiresAt,actor.id,now,body.courseId,body.userId,body.courseId,actor.id,actor.email),
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'quote.create',id,'{}',now)
  ]);
  if(!created.results.length)throw new AuthError('學員、課程或管理員狀態已變更',409);
  return {id};
}
export async function revokeCoachingQuote(db,actor,id,now=Date.now()) {
  if(!quoteIdOk(id))throw new AuthError('報價不存在',404);
  const [changed]=await db.batch([
    db.prepare("UPDATE coaching_quotes SET revoked_at=? WHERE id=? AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(now,id,actor.id,actor.email),
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'quote.revoke',id,'{}',now)
  ]);
  if(!changed.results.length)throw new AuthError('報價不存在、已撤銷或管理員狀態已變更',409);
  return {ok:true};
}
export async function getCoachingQuote(db,user,id,now=Date.now()) {
  if(!quoteIdOk(id))throw new AuthError('報價不存在或已失效',404);
  const row=await db.prepare('SELECT course_id,course_title,description,amount,credits,expires_at FROM coaching_quotes WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?').bind(id,user.id,now).first();
  if(!row)throw new AuthError('報價不存在或已失效',404);
  return {courseId:row.course_id,courseTitle:row.course_title,description:row.description,amount:row.amount,credits:row.credits,expiresAt:row.expires_at};
}
