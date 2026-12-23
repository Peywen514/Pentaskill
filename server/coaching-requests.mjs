import {randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';

const periods=new Set(['morning','afternoon','evening']);
function validate(input,now){
  if((input?.topic!=null&&typeof input.topic!=='string')||(input?.topic??'').trim().length>500||!Array.isArray(input?.preferences)||input.preferences.length<1||input.preferences.length>60)throw new AuthError('請選擇可上課日期與時段，討論內容最多 500 字');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),earliest=new Date(Date.parse(today+'T00:00:00Z')+2*86400000).toISOString().slice(0,10),seen=new Set();
  for(const p of input.preferences){
    if(!p||typeof p.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.day)||!periods.has(p.period))throw new AuthError('日期或時段不正確');
    const d=new Date(p.day+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==p.day||p.day<earliest)throw new AuthError('請選擇後天起的日期及時段');
    const key=p.day+':'+p.period;if(seen.has(key))throw new AuthError('日期與時段不可重複');seen.add(key);
  }
}
export async function createCoachingRequest(db,user,input,now=Date.now()){
  validate(input,now);const id=randomUUID();
  const statements=[db.prepare("INSERT INTO coaching_requests(id,user_id,topic,status,created_at,updated_at) SELECT ?,id,?,'pending',?,? FROM users WHERE id=? AND active=1").bind(id,(input.topic??'').trim(),now,now,user.id)];
  for(const p of input.preferences)statements.push(db.prepare('INSERT INTO coaching_request_preferences(request_id,day,period) VALUES(?,?,?)').bind(id,p.day,p.period));
  await db.batch(statements);return {id};
}
export async function listCoachingRequests(db,userId){
  const rows=await db.prepare(`SELECT r.id,r.user_id,r.topic,r.status,r.booking_id,r.created_at,u.name AS student_name,p.day,p.period,a.stage,a.revision AS assignment_revision,COALESCE(b.instructor_id,a.instructor_id) AS instructor_id,i.name AS instructor_name,b.starts_at,b.status AS booking_status,e.ends_at FROM coaching_requests r JOIN users u ON u.id=r.user_id JOIN coaching_request_preferences p ON p.request_id=r.id LEFT JOIN coaching_request_assignment a ON a.request_id=r.id LEFT JOIN coaching_bookings b ON b.id=r.booking_id LEFT JOIN users i ON i.id=COALESCE(b.instructor_id,a.instructor_id) LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id WHERE (? IS NULL OR r.user_id=?) ORDER BY r.created_at DESC,r.id,p.day,p.period LIMIT 3000`).bind(userId??null,userId??null).all();
  const entries=new Map();for(const r of rows.results){if(!entries.has(r.id))entries.set(r.id,{id:r.id,studentName:r.student_name,topic:r.topic,status:r.status,stage:r.stage??'unconfirmed',...(userId?{}:{assignmentRevision:r.assignment_revision??null}),instructorId:r.instructor_id,instructorName:r.instructor_name,bookingId:r.booking_id,bookingStatus:r.booking_status,startsAt:r.starts_at,endsAt:r.ends_at,createdAt:r.created_at,preferences:[]});entries.get(r.id).preferences.push({day:r.day,period:r.period});}return {requests:[...entries.values()]};
}
export async function assignCoachingRequest(db,actor,input,now=Date.now()){
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(input?.id??'')||!Object.hasOwn(input??{},'expectedRevision')||!(input.expectedRevision===null||(typeof input.expectedRevision==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(input.expectedRevision)))||!['unconfirmed','in_progress','agreed'].includes(input.stage)||!(input.instructorId===null||/^[a-zA-Z0-9_-]{1,80}$/.test(input.instructorId??''))||(input.stage==='agreed'&&!input.instructorId))throw new AuthError('請重新載入並填寫正確的安排資料');
  const revision=randomUUID();
  const [result]=await db.batch([db.prepare(`INSERT INTO coaching_request_assignment(request_id,instructor_id,stage,updated_by,updated_at,revision)
    SELECT r.id,?,?,?,?,? FROM coaching_requests r WHERE r.id=? AND r.status='pending'
    AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)
    AND (? IS NULL OR EXISTS(SELECT 1 FROM users WHERE id=? AND role='instructor' AND active=1))
    AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM coaching_request_assignment WHERE request_id=r.id)) OR (? IS NOT NULL AND EXISTS(SELECT 1 FROM coaching_request_assignment WHERE request_id=r.id AND revision=?)))
    ON CONFLICT(request_id) DO UPDATE SET instructor_id=excluded.instructor_id,stage=excluded.stage,updated_by=excluded.updated_by,updated_at=excluded.updated_at,revision=excluded.revision WHERE coaching_request_assignment.revision=? RETURNING request_id,revision`).bind(input.instructorId,input.stage,actor.id,now,revision,input.id,actor.id,actor.email,input.instructorId,input.instructorId,input.expectedRevision,input.expectedRevision,input.expectedRevision,input.expectedRevision),
    db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.request.assign',?,?,? WHERE changes()=1").bind(randomUUID(),actor.id,input.id,JSON.stringify({instructorId:input.instructorId,stage:input.stage}),now)]);
  if(!result.results.length)throw new AuthError('安排可能已被更新，或講師、管理員狀態已變更；請重新整理並核對',409);return {ok:true,revision:result.results[0].revision};
}
export async function confirmCoachingRequest(db,actor,input,now=Date.now()){
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(input?.id??'')||!/^[a-zA-Z0-9_-]{1,80}$/.test(input?.instructorId??'')||!/^[a-zA-Z0-9_-]{1,80}$/.test(input?.grantId??'')||!Number.isSafeInteger(input.startsAt)||!Number.isSafeInteger(input.endsAt)||input.startsAt<=now||input.endsAt<=input.startsAt||input.endsAt-input.startsAt>24*3600000)throw new AuthError('請選擇講師及堂數來源，並填寫有效的上課開始與結束時間');
  const bookingId=randomUUID();
  try{
    const [booking]=await db.batch([
      db.prepare(`INSERT INTO coaching_bookings(id,user_id,instructor_id,starts_at,topic,status,created_at,updated_at)
        SELECT ?,r.user_id,a.instructor_id,?,CASE WHEN length(r.topic)<4 THEN '個教課程' ELSE r.topic END,'reserved',?,?
        FROM coaching_requests r JOIN coaching_request_assignment a ON a.request_id=r.id
        JOIN users i ON i.id=a.instructor_id AND i.role='instructor' AND i.active=1
        JOIN users s ON s.id=r.user_id AND s.active=1
        WHERE r.id=? AND r.status='pending' AND a.stage='agreed' AND a.instructor_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)
        AND NOT EXISTS(SELECT 1 FROM coaching_bookings b LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
          WHERE b.status='reserved' AND (b.instructor_id=i.id OR b.user_id=r.user_id) AND b.starts_at<? AND COALESCE(e.ends_at,b.starts_at+3600000)>?) RETURNING id`).bind(bookingId,input.startsAt,now,now,input.id,input.instructorId,actor.id,actor.email,input.endsAt,input.startsAt),
      db.prepare('INSERT INTO coaching_booking_end_times(booking_id,ends_at) SELECT id,? FROM coaching_bookings WHERE id=?').bind(input.endsAt,bookingId),
      db.prepare('INSERT INTO coaching_credit_allocations(booking_id,grant_id) SELECT id,? FROM coaching_bookings WHERE id=?').bind(input.grantId,bookingId),
      db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,actor_id,reason,created_at) SELECT ?,user_id,'reserve',1,id,?,'管理員確認個教',? FROM coaching_bookings WHERE id=?").bind(randomUUID(),actor.id,now,bookingId),
      db.prepare("UPDATE coaching_requests SET status='confirmed',booking_id=?,updated_at=? WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM coaching_bookings WHERE id=?)").bind(bookingId,now,input.id,bookingId),
      db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.request.confirm',?,?,? WHERE changes()=1").bind(randomUUID(),actor.id,input.id,JSON.stringify({bookingId,startsAt:input.startsAt,endsAt:input.endsAt}),now),
      db.prepare(`INSERT INTO coaching_notifications(id,booking_id,recipient_id,recipient_role,event,created_at)
        SELECT 'reserved:'||b.id||':'||u.id,b.id,u.id,u.role,'reserved',? FROM coaching_bookings b JOIN coaching_requests r ON r.booking_id=b.id AND r.status='confirmed'
        JOIN users u ON u.active=1 AND (u.role='admin' OR (u.role='instructor' AND u.id=b.instructor_id))
        WHERE b.id=? ON CONFLICT(booking_id,recipient_id,event) DO NOTHING`).bind(now,bookingId)
    ]);
    if(!booking.results.length)throw new AuthError('需求、講師或時段狀態已變更，或上課時間衝突；請重新整理並核對安排',409);return {id:bookingId};
  }catch(error){if(error instanceof AuthError)throw error;if(/insufficient available credits|no valid credit for booking|UNIQUE constraint failed|FOREIGN KEY constraint failed/i.test(String(error.message)))throw new AuthError('所選堂數無法使用、已到期或時間衝突，請重新查詢',409);throw error}
}
