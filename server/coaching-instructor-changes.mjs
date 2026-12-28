import {randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';

const valid=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
export async function changeCoachingInstructor(db,actor,input,now=Date.now()){
  if(!valid(actor?.id)||typeof actor.email!=='string'||!valid(input?.id)||!valid(input?.expectedInstructorId)||!valid(input?.instructorId)||input.instructorId===input.expectedInstructorId||typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>500)throw new AuthError('請選擇不同的講師並填寫更換原因');
  const changeId=randomUUID();
  try{
    const [updated]=await db.batch([
      db.prepare(`UPDATE coaching_bookings SET instructor_id=?,updated_at=?
        WHERE id=? AND instructor_id=? AND status='reserved' AND starts_at>?
        AND (NOT EXISTS(SELECT 1 FROM coaching_requests WHERE booking_id=coaching_bookings.id) OR EXISTS(SELECT 1 FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id))
        AND NOT EXISTS(SELECT 1 FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id AND (typeof(ends_at)<>'integer' OR ends_at<=coaching_bookings.starts_at))
        AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)
        AND EXISTS(SELECT 1 FROM users WHERE id=? AND role='instructor' AND active=1)
        AND NOT EXISTS(SELECT 1 FROM coaching_bookings other LEFT JOIN coaching_booking_end_times e ON e.booking_id=other.id
          WHERE other.id<>coaching_bookings.id AND other.instructor_id=? AND other.status='reserved'
          AND other.starts_at<COALESCE((SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id),coaching_bookings.starts_at+3600000)
          AND ((e.ends_at IS NOT NULL AND (typeof(e.ends_at)<>'integer' OR e.ends_at<=other.starts_at)) OR (e.ends_at IS NULL AND EXISTS(SELECT 1 FROM coaching_requests existing WHERE existing.booking_id=other.id)) OR COALESCE(e.ends_at,other.starts_at+3600000)>coaching_bookings.starts_at)) RETURNING id`).bind(input.instructorId,now,input.id,input.expectedInstructorId,now,actor.id,actor.email,input.instructorId,input.instructorId),
      db.prepare("INSERT INTO coaching_instructor_changes(id,booking_id,old_instructor_id,new_instructor_id,actor_id,reason,created_at,starts_at,ends_at) SELECT ?,id,?,?,?,?,?,starts_at,(SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id) FROM coaching_bookings WHERE id=? AND changes()=1").bind(changeId,input.expectedInstructorId,input.instructorId,actor.id,input.reason.trim(),now,input.id),
      db.prepare("UPDATE coaching_request_assignment SET instructor_id=?,updated_by=?,updated_at=? WHERE request_id IN (SELECT id FROM coaching_requests WHERE booking_id=?) AND EXISTS(SELECT 1 FROM coaching_instructor_changes WHERE id=?)").bind(input.instructorId,actor.id,now,input.id,changeId),
      db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.instructor.change',?,?,? WHERE EXISTS(SELECT 1 FROM coaching_instructor_changes WHERE id=?)").bind(randomUUID(),actor.id,input.id,JSON.stringify({from:input.expectedInstructorId,to:input.instructorId,reason:input.reason.trim()}),now,changeId),
      db.prepare(`INSERT INTO coaching_instructor_change_notices(change_id,recipient_id,recipient_role)
        SELECT c.id,u.id,u.role FROM coaching_instructor_changes c JOIN coaching_bookings b ON b.id=c.booking_id JOIN users u
        ON u.active=1 AND (u.role='admin' OR (u.id=b.user_id AND u.role IN ('student','instructor','admin')) OR (u.role='instructor' AND u.id IN(c.old_instructor_id,c.new_instructor_id))) WHERE c.id=?`).bind(changeId)
    ]);
    if(!updated.results.length)throw new AuthError('預約或講師狀態已變更、上課時間無效，或新講師時間衝突；請重新整理並核對相關課程',409);
    return {ok:true};
  }catch(error){if(error instanceof AuthError)throw error;if(/UNIQUE constraint failed/i.test(String(error.message)))throw new AuthError('新講師時間衝突，請重新核對',409);throw error}
}
export async function listInstructorChangeNotices(db,user){
  const rows=await db.prepare(`SELECT c.id,c.created_at,n.read_at,(n.recipient_role='instructor' AND n.recipient_id=c.old_instructor_id) AS is_former,
    COALESCE(c.starts_at,b.starts_at) AS starts_at,CASE WHEN c.starts_at IS NULL THEN e.ends_at ELSE c.ends_at END AS ends_at,s.name AS student_name,
    CASE WHEN n.recipient_role='instructor' AND n.recipient_id=c.old_instructor_id THEN NULL ELSE old.name END AS old_name,
    CASE WHEN n.recipient_role='instructor' AND n.recipient_id=c.old_instructor_id THEN NULL ELSE new.name END AS new_name
    FROM coaching_instructor_change_notices n JOIN users u ON u.id=n.recipient_id AND u.role=n.recipient_role AND u.active=1
    JOIN coaching_instructor_changes c ON c.id=n.change_id JOIN coaching_bookings b ON b.id=c.booking_id LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
    JOIN users s ON s.id=b.user_id JOIN users old ON old.id=c.old_instructor_id JOIN users new ON new.id=c.new_instructor_id
    WHERE n.recipient_id=? ORDER BY c.created_at DESC,c.id DESC LIMIT 51`).bind(user.id).all();
  return {notices:rows.results.slice(0,50).map(r=>r.is_former?{id:r.id,createdAt:r.created_at,readAt:r.read_at,formerInstructor:true,startsAt:r.starts_at,endsAt:r.ends_at,studentName:r.student_name}:{id:r.id,createdAt:r.created_at,readAt:r.read_at,formerInstructor:false,startsAt:r.starts_at,studentName:r.student_name,oldInstructor:r.old_name,newInstructor:r.new_name}),hasMore:rows.results.length>50};
}
export async function markInstructorChangeNoticeRead(db,user,id,now=Date.now()){
  if(!valid(id)||!valid(user?.id))throw new AuthError('通知不存在',404);
  const [updated]=await db.batch([db.prepare(`UPDATE coaching_instructor_change_notices SET read_at=COALESCE(read_at,?)
    WHERE change_id=? AND recipient_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND role=coaching_instructor_change_notices.recipient_role AND active=1) RETURNING change_id`).bind(now,id,user.id,user.id)]);
  if(!updated.results.length)throw new AuthError('通知不存在',404);return {ok:true};
}
