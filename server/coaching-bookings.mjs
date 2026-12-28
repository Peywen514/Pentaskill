import {randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';

const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
function monthRange(month){if(typeof month!=='string'||!/^(?:19[7-9]\d|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/.test(month))throw new AuthError('月份格式不正確');const [year,number]=month.split('-').map(Number);return [Date.UTC(year,number-1,1)-8*3600000,Date.UTC(year,number,1)-8*3600000]}

// These operations remain disabled until credit expiry and isolated acceptance are complete.
export async function listCoachingSlots(db,now=Date.now()){
  const rows=await db.prepare(`SELECT s.instructor_id,u.name,s.starts_at FROM coaching_slots s JOIN users u ON u.id=s.instructor_id
    WHERE s.enabled=1 AND u.role='instructor' AND u.active=1 AND s.starts_at>=? AND s.starts_at<=?
    AND NOT EXISTS(SELECT 1 FROM coaching_bookings b WHERE b.instructor_id=s.instructor_id AND b.starts_at=s.starts_at AND b.status='reserved')
    ORDER BY s.starts_at,s.instructor_id LIMIT 201`).bind(now+72*3600000,now+180*86400000).all();
  return {slots:rows.results.slice(0,200).map(r=>({instructorId:r.instructor_id,instructorName:r.name,startsAt:r.starts_at})),hasMore:rows.results.length>200};
}
export async function listOwnCoachingBookings(db,user,useEndTimes=false){
  const rows=await db.prepare(`SELECT b.id,b.starts_at,${useEndTimes?'(SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=b.id)':'NULL'} AS ends_at,${useEndTimes?'EXISTS(SELECT 1 FROM coaching_requests WHERE booking_id=b.id)':'0'} AS requires_end_time,b.topic,b.status,u.name AS instructor_name FROM coaching_bookings b JOIN users u ON u.id=b.instructor_id
    WHERE b.user_id=? ORDER BY b.starts_at DESC,b.id DESC LIMIT 201`).bind(user.id).all();
  return {bookings:rows.results.slice(0,200).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,topic:r.topic,status:r.status,instructorName:r.instructor_name})),hasMore:rows.results.length>200};
}
export async function listOwnCoachingBookingPage(db,user,params){
  const raw=params.get('page')??'1',focus=params.get('focus');if(!validId(user?.id)||params.getAll('page').length>1||params.getAll('focus').length>1||!/^[1-9]\d{0,8}$/.test(raw)||(focus!==null&&!validId(focus)))throw new AuthError('頁數或預約編號不正確');
  const rows=await db.prepare(`WITH ordered AS (SELECT id,ROW_NUMBER() OVER (ORDER BY starts_at ASC,id ASC) AS position FROM coaching_bookings WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND active=1)),
    totals AS (SELECT COUNT(*) AS total FROM ordered), target AS (SELECT COALESCE((SELECT CAST((position-1)/10 AS INTEGER)+1 FROM ordered WHERE id=?),MIN(?,MAX(1,CAST((total+9)/10 AS INTEGER)))) AS page FROM totals),
    chosen AS (SELECT id,position FROM ordered WHERE position BETWEEN ((SELECT page FROM target)-1)*10+1 AND (SELECT page FROM target)*10)
    SELECT totals.total,target.page,chosen.position,b.id,b.starts_at,b.topic,b.status,e.ends_at,i.name AS instructor_name,EXISTS(SELECT 1 FROM coaching_requests r WHERE r.booking_id=b.id) AS requires_end_time FROM totals CROSS JOIN target LEFT JOIN chosen ON 1=1 LEFT JOIN coaching_bookings b ON b.id=chosen.id LEFT JOIN users i ON i.id=b.instructor_id LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id ORDER BY chosen.position`).bind(user.id,user.id,focus,Number(raw)).all();
  const first=rows.results[0],bookings=rows.results.filter(r=>r.id).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,topic:r.topic,status:r.status,instructorName:r.instructor_name}));return {bookings,page:first.page,total:first.total,pages:Math.ceil(first.total/10)};
}
export async function listInstructorCoachingBookings(db,user,useEndTimes=false){
  const rows=await db.prepare(`SELECT b.id,b.starts_at,${useEndTimes?'(SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=b.id)':'NULL'} AS ends_at,${useEndTimes?'EXISTS(SELECT 1 FROM coaching_requests WHERE booking_id=b.id)':'0'} AS requires_end_time,b.topic,b.status,s.name AS student_name FROM coaching_bookings b JOIN users s ON s.id=b.user_id
    WHERE b.instructor_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND role='instructor' AND active=1)
    ORDER BY b.starts_at DESC,b.id DESC LIMIT 201`).bind(user.id,user.id).all();
  return {bookings:rows.results.slice(0,200).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,topic:r.topic,status:r.status,studentName:r.student_name})),hasMore:rows.results.length>200};
}
export async function listInstructorCoachingTimeIssues(db,user,params){
  const raw=params.get('page')??'1',focus=params.get('focus');if(!validId(user?.id)||params.getAll('page').length>1||params.getAll('focus').length>1||!/^[1-9]\d{0,8}$/.test(raw)||(focus!==null&&!validId(focus)))throw new AuthError('頁數或預約編號不正確');
  const rows=await db.prepare(`WITH ordered AS (
    SELECT b.id,ROW_NUMBER() OVER (ORDER BY b.starts_at DESC,b.id DESC) AS position
    FROM coaching_bookings b LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
    WHERE b.instructor_id=? AND EXISTS(SELECT 1 FROM users me WHERE me.id=? AND me.role='instructor' AND me.active=1)
    AND (typeof(b.starts_at)<>'integer' OR b.starts_at NOT BETWEEN -8640000000000000 AND 8640000000000000
      OR (e.booking_id IS NOT NULL AND (typeof(e.ends_at)<>'integer' OR e.ends_at NOT BETWEEN -8640000000000000 AND 8640000000000000 OR e.ends_at<=b.starts_at))
      OR (e.booking_id IS NULL AND EXISTS(SELECT 1 FROM coaching_requests r WHERE r.booking_id=b.id)))
    ), totals AS (SELECT COUNT(*) AS total FROM ordered), target AS (SELECT COALESCE((SELECT CAST((position-1)/5 AS INTEGER)+1 FROM ordered WHERE id=?),MIN(?,MAX(1,CAST((total+4)/5 AS INTEGER)))) AS page FROM totals),
    chosen AS (SELECT id,position FROM ordered WHERE position BETWEEN ((SELECT page FROM target)-1)*5+1 AND (SELECT page FROM target)*5)
    SELECT totals.total,target.page,chosen.position,b.id,
      CASE WHEN typeof(b.starts_at)='integer' AND b.starts_at BETWEEN -8640000000000000 AND 8640000000000000 THEN b.starts_at END AS starts_at,
      CASE WHEN typeof(e.ends_at)='integer' AND e.ends_at BETWEEN -8640000000000000 AND 8640000000000000 THEN e.ends_at END AS ends_at,
      (e.booking_id IS NOT NULL OR EXISTS(SELECT 1 FROM coaching_requests r WHERE r.booking_id=b.id)) AS requires_end_time,
      b.status,s.name AS student_name FROM totals CROSS JOIN target LEFT JOIN chosen ON 1=1 LEFT JOIN coaching_bookings b ON b.id=chosen.id
      LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id LEFT JOIN users s ON s.id=b.user_id ORDER BY chosen.position`).bind(user.id,user.id,focus,Number(raw)).all();
  const first=rows.results[0],bookings=rows.results.filter(r=>r.id).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,status:r.status,studentName:r.student_name}));
  return {bookings,page:first.page,total:first.total,pages:Math.ceil(first.total/5)};
}
export async function listPersonalCoachingCalendar(db,user,month,audience){
  if(!validId(user?.id)||!['student','instructor'].includes(audience))throw new AuthError('未授權',403);
  const [start,end]=monthRange(month),instructor=audience==='instructor';
  const rows=await db.prepare(`SELECT b.id,b.starts_at,e.ends_at,b.status,other.name AS other_name,EXISTS(SELECT 1 FROM coaching_requests r WHERE r.booking_id=b.id) AS requires_end_time
    FROM coaching_bookings b JOIN users other ON other.id=${instructor?'b.user_id':'b.instructor_id'} LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
    WHERE ${instructor?'b.instructor_id':'b.user_id'}=? AND EXISTS(SELECT 1 FROM users me WHERE me.id=? AND me.active=1${instructor?" AND me.role='instructor'":''})
    AND b.starts_at>=? AND b.starts_at<? AND b.status IN ('reserved','completed') ORDER BY b.starts_at,b.id LIMIT 1001`).bind(user.id,user.id,start,end).all();
  return {month,bookings:rows.results.slice(0,1000).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,status:r.status,...(instructor?{studentName:r.other_name}:{instructorName:r.other_name})})),hasMore:rows.results.length>1000};
}
export async function listCoachingNotifications(db,user){
  const rows=await db.prepare(`SELECT n.id,n.event,n.created_at,n.read_at,b.starts_at,s.name AS student_name,CASE WHEN n.recipient_role='instructor' AND n.recipient_id<>b.instructor_id THEN NULL ELSE i.name END AS instructor_name
    FROM coaching_notifications n JOIN users u ON u.id=n.recipient_id AND u.role=n.recipient_role AND u.active=1
    JOIN coaching_bookings b ON b.id=n.booking_id JOIN users s ON s.id=b.user_id JOIN users i ON i.id=b.instructor_id
    WHERE n.recipient_id=? ORDER BY n.created_at DESC,n.id DESC LIMIT 101`).bind(user.id).all();
  return {notifications:rows.results.slice(0,100).map(r=>({id:r.id,event:r.event,createdAt:r.created_at,readAt:r.read_at,startsAt:r.starts_at,studentName:r.student_name,instructorName:r.instructor_name})),hasMore:rows.results.length>100};
}
export async function markCoachingNotificationRead(db,user,id,now=Date.now()){
  if(typeof id!=='string'||id.length>300)throw new AuthError('通知不存在',404);
  const [changed]=await db.batch([db.prepare(`UPDATE coaching_notifications SET read_at=COALESCE(read_at,?)
    WHERE id=? AND recipient_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND role=coaching_notifications.recipient_role AND active=1) RETURNING id`).bind(now,id,user.id,user.id)]);
  if(!changed.results.length)throw new AuthError('通知不存在',404);return {ok:true};
}
function notifyBooking(db,id,event,now){
  return db.prepare(`INSERT INTO coaching_notifications(id,booking_id,recipient_id,recipient_role,event,created_at)
    SELECT ?||':'||b.id||':'||u.id,b.id,u.id,u.role,?,? FROM coaching_bookings b JOIN users u
    ON u.active=1 AND (u.role='admin' OR (u.role='instructor' AND u.id=b.instructor_id))
    WHERE b.id=? AND changes()=1 ON CONFLICT(booking_id,recipient_id,event) DO NOTHING`).bind(event,event,now,id);
}
export async function listAdminCoachingBookings(db,useEndTimes=false){
  const rows=await db.prepare(`SELECT b.id,b.starts_at,b.topic,b.status,s.name AS student_name,i.name AS instructor_name,
    ${useEndTimes?"(SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=b.id)":"NULL"} AS ends_at,
    ${useEndTimes?"EXISTS(SELECT 1 FROM coaching_requests WHERE booking_id=b.id)":"0"} AS requires_end_time,
    EXISTS(SELECT 1 FROM coaching_credit_ledger r WHERE r.reference_id=b.id AND r.kind='refund') AS refunded
    FROM coaching_bookings b JOIN users s ON s.id=b.user_id JOIN users i ON i.id=b.instructor_id ORDER BY b.starts_at DESC,b.id DESC LIMIT 201`).all();
  return {bookings:rows.results.slice(0,200).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,topic:r.topic,status:r.status,studentName:r.student_name,instructorName:r.instructor_name,refunded:!!r.refunded})),hasMore:rows.results.length>200};
}
export async function listAdminCoachingBookingPage(db,params,useEndTimes=false){
  const raw=params.get('page')??'1',focus=params.get('focus'),view=params.get('view')??'current';
  if(params.getAll('page').length>1||params.getAll('focus').length>1||params.getAll('view').length>1||!/^[1-9]\d{0,8}$/.test(raw)||(focus!==null&&!validId(focus))||!['current','completed','time-issues'].includes(view))throw new AuthError('頁數、分類或預約編號不正確');
  if(view==='time-issues'&&!useEndTimes)throw new AuthError('時間待核對清單尚未啟用',503);
  const filter=view==='completed'?"status='completed'":view==='time-issues'?(useEndTimes?"status='reserved' AND (EXISTS(SELECT 1 FROM coaching_booking_end_times e WHERE e.booking_id=coaching_bookings.id AND (typeof(e.ends_at)<>'integer' OR e.ends_at<=coaching_bookings.starts_at)) OR (NOT EXISTS(SELECT 1 FROM coaching_booking_end_times e WHERE e.booking_id=coaching_bookings.id) AND EXISTS(SELECT 1 FROM coaching_requests r WHERE r.booking_id=coaching_bookings.id)))":"0"):"status IN ('reserved','cancelled')";
  const rows=await db.prepare(`WITH ordered AS (SELECT id,ROW_NUMBER() OVER (ORDER BY starts_at DESC,id DESC) AS position FROM coaching_bookings WHERE ${filter}),
    totals AS (SELECT COUNT(*) AS total FROM ordered), target AS (SELECT COALESCE((SELECT CAST((position-1)/5 AS INTEGER)+1 FROM ordered WHERE id=?),MIN(?,MAX(1,CAST((total+4)/5 AS INTEGER)))) AS page FROM totals),
    chosen AS (SELECT id,position FROM ordered WHERE position BETWEEN ((SELECT page FROM target)-1)*5+1 AND (SELECT page FROM target)*5)
    SELECT totals.total,target.page,chosen.position,b.id,b.starts_at,b.topic,b.status,s.name AS student_name,i.name AS instructor_name,
    ${useEndTimes?"(SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=b.id)":"NULL"} AS ends_at,
    ${useEndTimes?"EXISTS(SELECT 1 FROM coaching_requests WHERE booking_id=b.id)":"0"} AS requires_end_time,
    EXISTS(SELECT 1 FROM coaching_credit_ledger r WHERE r.reference_id=b.id AND r.kind='refund') AS refunded
    FROM totals CROSS JOIN target LEFT JOIN chosen ON 1=1 LEFT JOIN coaching_bookings b ON b.id=chosen.id LEFT JOIN users s ON s.id=b.user_id LEFT JOIN users i ON i.id=b.instructor_id ORDER BY chosen.position`).bind(focus,Number(raw)).all();
  const first=rows.results[0],bookings=rows.results.filter(r=>r.id).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,topic:r.topic,status:r.status,studentName:r.student_name,instructorName:r.instructor_name,refunded:!!r.refunded}));
  return {bookings,page:first.page,total:first.total,pages:Math.ceil(first.total/5),view};
}
export async function listAdminCoachingCalendar(db,month){
  const [start,end]=monthRange(month);
  const rows=await db.prepare(`SELECT b.id,b.starts_at,e.ends_at,b.status,s.name AS student_name,i.name AS instructor_name,EXISTS(SELECT 1 FROM coaching_requests r WHERE r.booking_id=b.id) AS requires_end_time
    FROM coaching_bookings b JOIN users s ON s.id=b.user_id JOIN users i ON i.id=b.instructor_id
    LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
    WHERE b.starts_at>=? AND b.starts_at<? AND b.status IN ('reserved','completed')
    ORDER BY b.starts_at,b.id LIMIT 1001`).bind(start,end).all();
  return {month,bookings:rows.results.slice(0,1000).map(r=>({id:r.id,startsAt:r.starts_at,endsAt:r.ends_at,requiresEndTime:!!r.requires_end_time,status:r.status,studentName:r.student_name,instructorName:r.instructor_name})),hasMore:rows.results.length>1000};
}
export async function listAdminCoachingSlots(db,now=Date.now()){
  const rows=await db.prepare(`SELECT s.instructor_id,s.starts_at,s.enabled,u.name,EXISTS(SELECT 1 FROM coaching_bookings b
    WHERE b.instructor_id=s.instructor_id AND b.starts_at=s.starts_at AND b.status='reserved') AS booked
    FROM coaching_slots s JOIN users u ON u.id=s.instructor_id WHERE s.starts_at>? ORDER BY s.starts_at,s.instructor_id LIMIT 201`).bind(now).all();
  return {slots:rows.results.slice(0,200).map(r=>({instructorId:r.instructor_id,instructorName:r.name,startsAt:r.starts_at,enabled:!!r.enabled,booked:!!r.booked})),hasMore:rows.results.length>200};
}
export async function setCoachingSlot(db,actor,input,now=Date.now()){
  if(!validId(actor?.id)||typeof actor.email!=='string'||!input||!validId(input.instructorId)||!Number.isSafeInteger(input.startsAt)||input.startsAt%3600000!==0||input.startsAt<=now||input.startsAt>now+180*86400000||typeof input.enabled!=='boolean'||(input.enabled&&input.startsAt<now+72*3600000))throw new AuthError('排班資料不正確');
  const [changed]=await db.batch([
    db.prepare(`INSERT INTO coaching_slots(instructor_id,starts_at,enabled,updated_by,updated_at)
      SELECT i.id,?,?,?,? FROM users i WHERE i.id=? AND i.role='instructor' AND (?=0 OR i.active=1)
      AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)
      AND NOT EXISTS(SELECT 1 FROM coaching_bookings WHERE instructor_id=i.id AND starts_at=? AND status='reserved')
      ON CONFLICT(instructor_id,starts_at) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at RETURNING instructor_id`).bind(input.startsAt,input.enabled?1:0,actor.id,now,input.instructorId,input.enabled?1:0,actor.id,actor.email,input.startsAt),
    db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.slot',?,?,? WHERE changes()=1").bind(randomUUID(),actor.id,input.instructorId,JSON.stringify({startsAt:input.startsAt,enabled:input.enabled}),now)
  ]);
  if(!changed.results.length)throw new AuthError('管理員、講師或時段狀態已變更；已有預約的時段不能關閉',409);
  return {ok:true};
}

export async function reserveCoaching(db,user,input,now=Date.now()){
  if(!input||!validId(input.instructorId)||!Number.isSafeInteger(input.startsAt)||input.startsAt%3600000!==0||input.startsAt<now+72*3600000||input.startsAt>now+180*86400000||typeof input.topic!=='string'||input.topic.trim().length<4||input.topic.trim().length>500)throw new AuthError('預約資料不正確');
  const id=randomUUID();
  try{
    const [booking]=await db.batch([
      db.prepare("INSERT INTO coaching_bookings(id,user_id,instructor_id,starts_at,topic,status,created_at,updated_at) SELECT ?,u.id,i.id,?,?,'reserved',?,? FROM users u JOIN users i ON i.id=? AND i.role='instructor' AND i.active=1 JOIN coaching_slots s ON s.instructor_id=i.id AND s.starts_at=? AND s.enabled=1 WHERE u.id=? AND u.active=1 RETURNING id").bind(id,input.startsAt,input.topic.trim(),now,now,input.instructorId,input.startsAt,user.id),
      db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,actor_id,reason,created_at) SELECT ?,user_id,'reserve',1,id,user_id,'預約個教',? FROM coaching_bookings WHERE id=?").bind(randomUUID(),now,id),
      notifyBooking(db,id,'reserved',now)
    ]);
    if(!booking.results.length)throw new AuthError('帳號或講師不可預約',409);
    return {id};
  }catch(error){
    if(error instanceof AuthError)throw error;
    if(/insufficient available credits|no valid credit for booking|UNIQUE constraint failed/i.test(String(error.message)))throw new AuthError('可用堂數不足、堂數已到期或時段已被預約',409);
    throw error;
  }
}

export async function cancelCoaching(db,user,id,now=Date.now()){
  if(!validId(id))throw new AuthError('預約不存在',404);
  const [changed]=await db.batch([
    db.prepare("UPDATE coaching_bookings SET status='cancelled',updated_at=? WHERE id=? AND user_id=? AND status='reserved' AND starts_at>=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND active=1) RETURNING id").bind(now,id,user.id,now+48*3600000,user.id),
    db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,actor_id,reason,created_at) SELECT ?,user_id,'release',1,id,user_id,'取消預約釋放堂數',? FROM coaching_bookings WHERE id=? AND changes()=1").bind(randomUUID(),now,id),
    notifyBooking(db,id,'cancelled',now)
  ]);
  if(!changed.results.length)throw new AuthError('預約不存在、已取消或距離上課不足 48 小時',409);
  return {ok:true};
}

function validateReview(actor,input){
  if(!validId(actor?.id)||typeof actor.email!=='string'||!validId(input?.id)||typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>500)throw new AuthError('確認資料不正確');
}

// Manual confirmation is intentionally separate from attendance-provider events.
export async function completeCoaching(db,actor,input,now=Date.now(),useEndTimes=false){
  validateReview(actor,input);const ledgerId=randomUUID();
  const [changed]=await db.batch([
    db.prepare(`UPDATE coaching_bookings SET status='completed',updated_at=? WHERE id=? AND status='reserved' AND ${useEndTimes?"COALESCE((SELECT ends_at FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id),starts_at+3600000)<=? AND (NOT EXISTS(SELECT 1 FROM coaching_requests WHERE booking_id=coaching_bookings.id) OR EXISTS(SELECT 1 FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id)) AND NOT EXISTS(SELECT 1 FROM coaching_booking_end_times WHERE booking_id=coaching_bookings.id AND (typeof(ends_at)<>'integer' OR ends_at<=coaching_bookings.starts_at))":"starts_at+3600000<=?"} AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id`).bind(now,input.id,now,actor.id,actor.email),
    db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,actor_id,reason,created_at) SELECT ?,user_id,'consume',1,id,?,?,? FROM coaching_bookings WHERE id=? AND changes()=1").bind(ledgerId,actor.id,input.reason.trim(),now,input.id),
    db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.booking.complete',?,?,? WHERE EXISTS(SELECT 1 FROM coaching_credit_ledger WHERE id=?)").bind(randomUUID(),actor.id,input.id,JSON.stringify({ledgerId}),now,ledgerId)
  ]);
  if(!changed.results.length)throw new AuthError('預約狀態、上課時間或管理員身分不正確',409);
  return {ok:true};
}

export async function refundCoaching(db,actor,input,now=Date.now()){
  validateReview(actor,input);const ledgerId=randomUUID();
  const [result]=await db.batch([
    db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,actor_id,reason,created_at) SELECT ?,b.user_id,'refund',1,b.id,?,?,? FROM coaching_bookings b WHERE b.id=? AND b.status='completed' AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) AND NOT EXISTS(SELECT 1 FROM coaching_credit_ledger WHERE kind='refund' AND reference_id=b.id) RETURNING id").bind(ledgerId,actor.id,input.reason.trim(),now,input.id,actor.id,actor.email),
    db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.booking.refund',?,?,? WHERE EXISTS(SELECT 1 FROM coaching_credit_ledger WHERE id=?)").bind(randomUUID(),actor.id,input.id,JSON.stringify({ledgerId}),now,ledgerId)
  ]);
  if(!result.results.length)throw new AuthError('預約未完成、已退還或管理員身分不正確',409);
  return {ok:true};
}
