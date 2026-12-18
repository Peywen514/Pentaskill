import {randomUUID} from 'node:crypto';
import {normalizeEmail} from './auth-core.mjs';

export async function listCoachingEmailStatus(db,enabled){
  const rows=await db.prepare(`SELECT o.status,o.attempts,o.last_error_code,o.updated_at,n.event,u.name,n.recipient_role,b.starts_at
    FROM coaching_email_outbox o JOIN coaching_notifications n ON n.id=o.notification_id
    JOIN users u ON u.id=n.recipient_id JOIN coaching_bookings b ON b.id=n.booking_id
    ORDER BY n.created_at DESC,n.id DESC LIMIT 101`).all();
  return {enabled,items:rows.results.slice(0,100).map(r=>({status:r.status,attempts:r.attempts,errorCode:r.last_error_code,updatedAt:r.updated_at,event:r.event,recipientName:r.name,recipientRole:r.recipient_role,startsAt:r.starts_at})),hasMore:rows.results.length>100};
}

// Test-only. No binding or schedule is enabled by default.
export async function processCoachingEmails(db,env,now=Date.now()){
  if(env.CLOUD_PREVIEW!=='true'||env.COACHING_BOOKINGS_ENABLED!=='true'||env.COACHING_EMAIL_ENABLED!=='true'||typeof env.EMAIL?.send!=='function')return {processed:0,disabled:true};
  let allowed,from,origin;
  try{const addresses=env.COACHING_EMAIL_TEST_RECIPIENTS.split(',');if(!addresses.length||addresses.length>10)throw Error();allowed=new Set(addresses.map(x=>normalizeEmail(x.trim())));from=normalizeEmail(env.COACHING_EMAIL_FROM);const u=new URL(env.COACHING_EMAIL_SITE_ORIGIN);if(u.protocol!=='https:'||u.origin!==env.COACHING_EMAIL_SITE_ORIGIN)throw Error();origin=u.origin}catch{return {processed:0,disabled:true}}
  // A crash after sending is ambiguous. Never automatically resend an expired claim.
  await db.batch([db.prepare("UPDATE coaching_email_outbox SET status='uncertain',last_error_code='CLAIM_EXPIRED',updated_at=? WHERE status='sending' AND lease_until<=?").bind(now,now)]);
  let processed=0;
  for(let i=0;i<10;i++){
    const token=randomUUID();
    const [claim]=await db.batch([db.prepare(`UPDATE coaching_email_outbox SET status='sending',claim_token=?,lease_until=?,attempts=attempts+1,updated_at=?
      WHERE notification_id=(SELECT notification_id FROM coaching_email_outbox WHERE status='pending' AND next_attempt_at<=? ORDER BY next_attempt_at,notification_id LIMIT 1)
      AND status='pending' RETURNING notification_id,attempts`).bind(token,now+120000,now,now)]);
    const item=claim.results[0];if(!item)break;processed++;
    const row=await db.prepare(`SELECT n.event,n.recipient_role,u.email,u.email_verified,u.active,u.role,b.starts_at
      FROM coaching_notifications n JOIN users u ON u.id=n.recipient_id JOIN coaching_bookings b ON b.id=n.booking_id WHERE n.id=?`).bind(item.notification_id).first();
    let recipient='';try{recipient=normalizeEmail(row?.email)}catch{}
    if(!row||row.active!==1||row.role!==row.recipient_role||row.email_verified!==1||!allowed.has(recipient)){
      await db.batch([db.prepare("UPDATE coaching_email_outbox SET status='blocked',last_error_code='RECIPIENT_NOT_APPROVED',updated_at=? WHERE notification_id=? AND status='sending' AND claim_token=?").bind(now,item.notification_id,token)]);continue;
    }
    const when=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(row.starts_at));
    const subject=row.event==='reserved'?'精五門：個教預約通知':'精五門：個教預約取消通知';
    const text=`${row.event==='reserved'?'有一筆新的個教預約。':'有一筆個教預約已取消。'}\n時間：${when}（台北時間）\n請登入精五門查看詳情：${origin}/\n`;
    let sent;
    try{sent=await env.EMAIL.send({from,to:recipient,subject,text})}catch(error){
      const rateLimited=error?.code==='E_RATE_LIMIT_EXCEEDED',state=rateLimited?(item.attempts<3?'pending':'failed'):'uncertain';
      await db.batch([db.prepare("UPDATE coaching_email_outbox SET status=?,next_attempt_at=?,last_error_code=?,updated_at=? WHERE notification_id=? AND status='sending' AND claim_token=?").bind(state,now+300000,rateLimited?'RATE_LIMIT':'SEND_UNCERTAIN',now,item.notification_id,token)]);continue;
    }
    // Provider acceptance is not proof of delivery.
    const messageId=typeof sent?.messageId==='string'&&sent.messageId.length>0&&sent.messageId.length<=300?sent.messageId:null;
    await db.batch([db.prepare("UPDATE coaching_email_outbox SET status=?,provider_message_id=?,last_error_code=?,updated_at=? WHERE notification_id=? AND status='sending' AND claim_token=?").bind(messageId?'sent':'uncertain',messageId,messageId?null:'MISSING_PROVIDER_ID',now,item.notification_id,token)]);
  }
  return {processed,disabled:false};
}
