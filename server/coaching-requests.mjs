import {randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';

const periods=new Set(['morning','afternoon','evening']);
function validate(input,now,enforceFuture=true){
  if((input?.topic!=null&&typeof input.topic!=='string')||(input?.topic??'').trim().length>500||!Array.isArray(input?.preferences)||input.preferences.length<1||input.preferences.length>60)throw new AuthError('請選擇可上課日期與時段，討論內容最多 500 字');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),earliest=new Date(Date.parse(today+'T00:00:00Z')+2*86400000).toISOString().slice(0,10),seen=new Set();
  for(const p of input.preferences){
    if(!p||typeof p.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.day)||!periods.has(p.period))throw new AuthError('日期或時段不正確');
    const d=new Date(p.day+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==p.day||(enforceFuture&&p.day<earliest))throw new AuthError('請選擇後天起的日期及時段');
    const key=p.day+':'+p.period;if(seen.has(key))throw new AuthError('日期與時段不可重複');seen.add(key);
  }
}
export async function createCoachingRequest(db,user,input,now=Date.now()){
  if(typeof input?.clientRequestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.clientRequestId))throw new AuthError('頁面已更新，請重新整理後再送出');
  validate(input,now,false);
  const payload=JSON.stringify({topic:(input.topic??'').trim(),preferences:input.preferences.map(p=>({day:p.day,period:p.period})).sort((a,b)=>a.day.localeCompare(b.day)||a.period.localeCompare(b.period))});
  const existing=()=>db.prepare("SELECT k.request_id,k.payload FROM coaching_request_idempotency k JOIN users u ON u.id=k.user_id AND u.active=1 WHERE k.user_id=? AND k.client_key=?").bind(user.id,input.clientRequestId).first();
  const prior=await existing();if(prior){if(prior.payload!==payload)throw new AuthError('這筆送出紀錄的內容已不同，請重新整理後確認',409);return {id:prior.request_id}}
  validate(input,now);const id=randomUUID();
  const statements=[db.prepare("INSERT INTO coaching_requests(id,user_id,topic,status,created_at,updated_at) SELECT ?,id,?,'pending',?,? FROM users WHERE id=? AND active=1").bind(id,(input.topic??'').trim(),now,now,user.id)];
  for(const p of input.preferences)statements.push(db.prepare('INSERT INTO coaching_request_preferences(request_id,day,period) VALUES(?,?,?)').bind(id,p.day,p.period));
  statements.push(db.prepare('INSERT INTO coaching_request_idempotency(user_id,client_key,request_id,payload,created_at) VALUES(?,?,?,?,?)').bind(user.id,input.clientRequestId,id,payload,now));
  try{await db.batch(statements)}catch(error){let recovered;try{recovered=await existing()}catch{throw error}if(!recovered)throw error;if(recovered.payload!==payload)throw new AuthError('這筆送出紀錄的內容已不同，請重新整理後確認',409);return {id:recovered.request_id}}
  return {id};
}
function mapRequests(rows,userId){
  const entries=new Map();for(const r of rows){if(!entries.has(r.id))entries.set(r.id,{id:r.id,studentName:r.student_name,topic:r.topic,status:r.status,stage:r.stage??'unconfirmed',...(userId?{}:{assignmentRevision:r.assignment_revision??null}),instructorId:r.instructor_id,instructorName:r.instructor_name,bookingId:r.booking_id,bookingStatus:r.booking_status,startsAt:r.starts_at,endsAt:r.ends_at,createdAt:r.created_at,preferences:[]});if(r.day!=null)entries.get(r.id).preferences.push({day:r.day,period:r.period});}return [...entries.values()];
}
export async function listCoachingRequests(db,userId,requestId=null){
  const rows=await db.prepare(`SELECT r.id,r.user_id,r.topic,r.status,r.booking_id,r.created_at,u.name AS student_name,p.day,p.period,a.stage,a.revision AS assignment_revision,COALESCE(b.instructor_id,a.instructor_id) AS instructor_id,i.name AS instructor_name,b.starts_at,b.status AS booking_status,e.ends_at FROM coaching_requests r JOIN users u ON u.id=r.user_id JOIN coaching_request_preferences p ON p.request_id=r.id LEFT JOIN coaching_request_assignment a ON a.request_id=r.id LEFT JOIN coaching_bookings b ON b.id=r.booking_id LEFT JOIN users i ON i.id=COALESCE(b.instructor_id,a.instructor_id) LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id WHERE (? IS NULL OR r.user_id=?) AND (? IS NULL OR r.id=?) ORDER BY r.created_at DESC,r.id,p.day,p.period LIMIT 3001`).bind(userId??null,userId??null,requestId,requestId).all();
  // Do not return a partly loaded request at the row boundary.
  const hasMore=rows.results.length>3000;if(hasMore){const lastId=rows.results.at(-1).id;while(rows.results.at(-1)?.id===lastId)rows.results.pop()}
  return {requests:mapRequests(rows.results,userId),hasMore};
}
export async function getAdminCoachingRequest(db,id){
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw new AuthError('意願編號不正確');
  const result=await listCoachingRequests(db,null,id);if(!result.requests.length)throw new AuthError('找不到這筆意願',404);return {request:result.requests[0]};
}
export async function listAdminCoachingRequestView(db,params){
  const raw=params.get('page')??'1',focus=params.get('focus'),status=params.get('status')??'pending',instructor=params.get('instructor')??'all';
  if(['page','focus','status','instructor'].some(key=>params.getAll(key).length>1)||!/^[1-9]\d{0,8}$/.test(raw)||(focus!==null&&!/^[a-zA-Z0-9_-]{1,80}$/.test(focus))||!['pending','confirmed'].includes(status)||!/^[a-zA-Z0-9_-]{1,80}$/.test(instructor))throw new AuthError('篩選條件或頁數不正確');
  const rows=await db.prepare(`WITH ordered AS (
    SELECT r.id,ROW_NUMBER() OVER (ORDER BY r.created_at DESC,r.id ASC) AS position FROM coaching_requests r
    LEFT JOIN coaching_request_assignment a ON a.request_id=r.id LEFT JOIN coaching_bookings b ON b.id=r.booking_id
    WHERE r.status=? AND (?='all' OR (?='none' AND COALESCE(b.instructor_id,a.instructor_id) IS NULL) OR (? NOT IN ('all','none') AND COALESCE(b.instructor_id,a.instructor_id)=?))
  ), totals AS (SELECT COUNT(*) AS total FROM ordered), chosen AS (SELECT id,position FROM ordered WHERE position=COALESCE((SELECT position FROM ordered WHERE id=?),MIN(?,MAX(1,(SELECT total FROM totals)))))
  SELECT totals.total,chosen.position,r.id,r.topic,r.status,r.booking_id,r.created_at,u.name AS student_name,p.day,p.period,a.stage,a.revision AS assignment_revision,COALESCE(b.instructor_id,a.instructor_id) AS instructor_id,i.name AS instructor_name,b.starts_at,b.status AS booking_status,e.ends_at
  FROM totals LEFT JOIN chosen ON 1=1 LEFT JOIN coaching_requests r ON r.id=chosen.id LEFT JOIN users u ON u.id=r.user_id LEFT JOIN coaching_request_preferences p ON p.request_id=r.id LEFT JOIN coaching_request_assignment a ON a.request_id=r.id LEFT JOIN coaching_bookings b ON b.id=r.booking_id LEFT JOIN users i ON i.id=COALESCE(b.instructor_id,a.instructor_id) LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id ORDER BY p.day,p.period`).bind(status,instructor,instructor,instructor,instructor,focus,Number(raw)).all();
  const first=rows.results[0],request=first.id?mapRequests(rows.results,null)[0]:null;return {request,page:first.position??1,total:first.total,status,instructor};
}
// Keyset pagination is based on immutable creation time and ID, not mutable status.
export async function listCoachingRequestPage(db,userId,params){
  const time=params.get('afterTime'),id=params.get('afterId');
  if(params.getAll('afterTime').length>1||params.getAll('afterId').length>1||(time===null)!==(id===null)||(time!==null&&(!/^\d{1,16}$/.test(time)||!Number.isSafeInteger(Number(time))||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))))throw new AuthError('分頁資料不正確');
  const cursor=time===null?null:Number(time);
  const rows=await db.prepare(`WITH selected AS (
    SELECT id,created_at FROM coaching_requests WHERE (? IS NULL OR user_id=?)
    AND (? IS NULL OR created_at<? OR (created_at=? AND id>?))
    ORDER BY created_at DESC,id ASC LIMIT 26
  ) SELECT r.id,r.user_id,r.topic,r.status,r.booking_id,r.created_at,u.name AS student_name,p.day,p.period,a.stage,a.revision AS assignment_revision,COALESCE(b.instructor_id,a.instructor_id) AS instructor_id,i.name AS instructor_name,b.starts_at,b.status AS booking_status,e.ends_at
    FROM selected x JOIN coaching_requests r ON r.id=x.id JOIN users u ON u.id=r.user_id JOIN coaching_request_preferences p ON p.request_id=r.id
    LEFT JOIN coaching_request_assignment a ON a.request_id=r.id LEFT JOIN coaching_bookings b ON b.id=r.booking_id LEFT JOIN users i ON i.id=COALESCE(b.instructor_id,a.instructor_id) LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
    ORDER BY r.created_at DESC,r.id ASC,p.day,p.period`).bind(userId??null,userId??null,cursor,cursor,cursor,id).all();
  const requests=mapRequests(rows.results,userId),hasMore=requests.length>25;if(hasMore)requests.pop();const last=requests.at(-1);
  return {requests,hasMore,nextCursor:hasMore?{afterTime:last.createdAt,afterId:last.id}:null};
}
export async function listCoachingRequestsByTime(db,userId,params){
  const raw=params.get('page')??'1';if(params.getAll('page').length>1||!/^[1-9]\d{0,5}$/.test(raw))throw new AuthError('頁數不正確');
  const page=Number(raw),offset=(page-1)*10;
  const rows=await db.prepare(`WITH selected AS (
    SELECT r.id,MIN(p.day||CASE p.period WHEN 'morning' THEN '0' WHEN 'afternoon' THEN '1' ELSE '2' END) AS first_time
    FROM coaching_requests r JOIN coaching_request_preferences p ON p.request_id=r.id
    WHERE r.user_id=? GROUP BY r.id ORDER BY first_time ASC,r.id ASC LIMIT 11 OFFSET ?
  ) SELECT r.id,r.user_id,r.topic,r.status,r.booking_id,r.created_at,u.name AS student_name,p.day,p.period,a.stage,a.revision AS assignment_revision,COALESCE(b.instructor_id,a.instructor_id) AS instructor_id,i.name AS instructor_name,b.starts_at,b.status AS booking_status,e.ends_at
    FROM selected x JOIN coaching_requests r ON r.id=x.id JOIN users u ON u.id=r.user_id JOIN coaching_request_preferences p ON p.request_id=r.id
    LEFT JOIN coaching_request_assignment a ON a.request_id=r.id LEFT JOIN coaching_bookings b ON b.id=r.booking_id LEFT JOIN users i ON i.id=COALESCE(b.instructor_id,a.instructor_id) LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
    ORDER BY x.first_time ASC,r.id ASC,p.day ASC,CASE p.period WHEN 'morning' THEN 0 WHEN 'afternoon' THEN 1 ELSE 2 END`).bind(userId,offset).all();
  const requests=mapRequests(rows.results,userId),hasMore=requests.length>10;if(hasMore)requests.pop();return {requests,page,hasMore};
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
  if(input&&Object.hasOwn(input,'grantId'))throw new AuthError('個教安排方式已更新，請重新整理後再確認課程',409);
  if(typeof input?.expectedRevision!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(input.expectedRevision))throw new AuthError('個教安排方式已更新，請重新整理後再確認課程',409);
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(input?.id??'')||!/^[a-zA-Z0-9_-]{1,80}$/.test(input?.instructorId??'')||!Number.isSafeInteger(input.startsAt)||!Number.isSafeInteger(input.endsAt)||input.startsAt<=now||input.endsAt<=input.startsAt||input.endsAt-input.startsAt>24*3600000)throw new AuthError('請選擇講師並填寫有效的上課開始與結束時間');
  const bookingId=randomUUID();
  try{
    const [booking]=await db.batch([
      db.prepare(`INSERT INTO coaching_bookings(id,user_id,instructor_id,starts_at,topic,status,created_at,updated_at)
        SELECT ?,r.user_id,a.instructor_id,?,CASE WHEN length(r.topic)<4 THEN '個教課程' ELSE r.topic END,'reserved',?,?
        FROM coaching_requests r JOIN coaching_request_assignment a ON a.request_id=r.id
        JOIN users i ON i.id=a.instructor_id AND i.role='instructor' AND i.active=1
        JOIN users s ON s.id=r.user_id AND s.active=1
        WHERE r.id=? AND r.status='pending' AND a.stage='agreed' AND a.instructor_id=? AND a.revision=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)
        AND NOT EXISTS(SELECT 1 FROM coaching_bookings b LEFT JOIN coaching_booking_end_times e ON e.booking_id=b.id
          WHERE b.status='reserved' AND (b.instructor_id=i.id OR b.user_id=r.user_id) AND b.starts_at<?
          AND ((e.ends_at IS NOT NULL AND (typeof(e.ends_at)<>'integer' OR e.ends_at<=b.starts_at)) OR (e.ends_at IS NULL AND EXISTS(SELECT 1 FROM coaching_requests existing WHERE existing.booking_id=b.id)) OR COALESCE(e.ends_at,b.starts_at+3600000)>?)) RETURNING id`).bind(bookingId,input.startsAt,now,now,input.id,input.instructorId,input.expectedRevision,actor.id,actor.email,input.endsAt,input.startsAt),
      db.prepare('INSERT INTO coaching_booking_end_times(booking_id,ends_at) SELECT id,? FROM coaching_bookings WHERE id=?').bind(input.endsAt,bookingId),
      db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,actor_id,reason,created_at) SELECT ?,user_id,'reserve',1,id,?,'管理員確認個教',? FROM coaching_bookings WHERE id=?").bind(randomUUID(),actor.id,now,bookingId),
      db.prepare("UPDATE coaching_requests SET status='confirmed',booking_id=?,updated_at=? WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM coaching_bookings WHERE id=?)").bind(bookingId,now,input.id,bookingId),
      db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'coaching.request.confirm',?,?,? WHERE changes()=1").bind(randomUUID(),actor.id,input.id,JSON.stringify({bookingId,startsAt:input.startsAt,endsAt:input.endsAt}),now),
      db.prepare(`INSERT INTO coaching_notifications(id,booking_id,recipient_id,recipient_role,event,created_at)
        SELECT 'reserved:'||b.id||':'||u.id,b.id,u.id,u.role,'reserved',? FROM coaching_bookings b JOIN coaching_requests r ON r.booking_id=b.id AND r.status='confirmed'
        JOIN users u ON u.active=1 AND (u.role='admin' OR (u.role='instructor' AND u.id=b.instructor_id))
        WHERE b.id=? ON CONFLICT(booking_id,recipient_id,event) DO NOTHING`).bind(now,bookingId)
    ]);
    if(!booking.results.length)throw new AuthError('需求或講師狀態已變更、既有課程時間無效，或上課時間衝突；請重新整理並核對安排',409);return {id:bookingId};
  }catch(error){if(error instanceof AuthError)throw error;if(/insufficient available credits|no valid credit for booking|UNIQUE constraint failed|FOREIGN KEY constraint failed/i.test(String(error.message)))throw new AuthError('可用個教堂數不足、上課時已到期或時間衝突，請重新確認',409);throw error}
}
