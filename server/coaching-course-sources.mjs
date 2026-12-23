import {AuthError} from './auth-core.mjs';

// This is an advisory view of test-order grants, not a reservation or an instructor assignment.
export async function listRequestCourseSources(db,requestId,now=Date.now()){
  if(typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(requestId))throw new AuthError('需求資料不正確');
  const request=await db.prepare("SELECT id FROM coaching_requests WHERE id=? AND status='pending'").bind(requestId).first();
  if(!request)throw new AuthError('時間意願不存在或已處理',404);
  const result=await db.prepare(`SELECT g.id,g.quantity,l.expires_at,
    (SELECT COUNT(*) FROM coaching_credit_allocations a WHERE a.grant_id=g.id AND NOT EXISTS
      (SELECT 1 FROM coaching_credit_ledger x WHERE x.reference_id=a.booking_id AND x.kind IN ('release','refund'))) AS allocated,
    o.course_id,o.course_title,e.course_id AS entitled_course_id,
    CASE WHEN json_valid(c.data) THEN json_extract(c.data,'$.instructorUserId') END AS instructor_id,
    i.name AS instructor_name,i.role AS instructor_role,i.active AS instructor_active
    FROM coaching_requests r JOIN coaching_credit_ledger g ON g.user_id=r.user_id AND g.kind='grant'
    JOIN coaching_credit_lots l ON l.grant_id=g.id AND l.expires_at>?
    LEFT JOIN quote_test_orders o ON o.merchant_trade_no=g.reference_id AND o.user_id=g.user_id AND o.status='paid' AND o.credits=g.quantity
    LEFT JOIN quote_test_course_entitlements e ON e.merchant_trade_no=o.merchant_trade_no AND e.user_id=g.user_id AND e.course_id=o.course_id AND e.revoked_at IS NULL
    LEFT JOIN courses c ON c.id=e.course_id
    LEFT JOIN users i ON i.id=CASE WHEN json_valid(c.data) THEN json_extract(c.data,'$.instructorUserId') END
    WHERE r.id=? AND g.created_at<=? ORDER BY l.expires_at,g.created_at,g.id LIMIT 201`).bind(now,requestId,now).all();
  const lots=result.results.filter(r=>r.quantity>r.allocated);
  return {sources:lots.slice(0,200).map(r=>({grantId:r.id,remaining:r.quantity-r.allocated,expiresAt:r.expires_at,
    courseTitle:r.entitled_course_id?r.course_title:null,
    instructorName:r.entitled_course_id&&r.instructor_role==='instructor'&&r.instructor_active===1?r.instructor_name:null,
    courseVerified:!!r.entitled_course_id})),hasMore:result.results.length>200};
}
