import {AuthError} from './auth-core.mjs';
import {pricePlan} from '../src/domain.js';

const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
export async function getCloudCart(db,user){
  const rows=await db.prepare('SELECT i.course_id,i.kind,i.created_at,c.data,c.published FROM cloud_cart_items i JOIN courses c ON c.id=i.course_id WHERE i.user_id=? ORDER BY i.created_at,i.course_id,i.kind').bind(user.id).all();
  return {items:rows.results.map(row=>{
    const course={...JSON.parse(row.data),id:row.course_id};
    return {id:row.course_id+':'+row.kind,...pricePlan(course,row.kind),status:'preview_draft',paid:false,entitlements:[],createdAt:new Date(row.created_at).toISOString(),published:!!row.published};
  })};
}
export async function updateCloudCart(db,user,input,now=Date.now()){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['courseId','kind','selected'].includes(k))||!validId(input.courseId)||!['recorded','coaching'].includes(input.kind)||typeof input.selected!=='boolean')throw new AuthError('購物車資料不正確');
  if(input.selected){
    const [result]=await db.batch([db.prepare(`INSERT INTO cloud_cart_items(user_id,course_id,kind,created_at)
      SELECT u.id,c.id,?,? FROM users u JOIN courses c ON c.id=? AND c.published=1
      WHERE u.id=? AND u.active=1 AND (EXISTS(SELECT 1 FROM cloud_cart_items WHERE user_id=u.id AND course_id=c.id AND kind=?) OR (SELECT count(*) FROM cloud_cart_items WHERE user_id=u.id)<20)
      ON CONFLICT(user_id,course_id,kind) DO UPDATE SET kind=excluded.kind RETURNING user_id`).bind(input.kind,now,input.courseId,user.id,input.kind)]);
    if(!result.results.length)throw new AuthError('課程未上架或購物車已滿',409);
  } else {
    await db.prepare('DELETE FROM cloud_cart_items WHERE user_id=? AND course_id=? AND kind=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND active=1)').bind(user.id,input.courseId,input.kind,user.id).run();
  }
  return getCloudCart(db,user);
}
