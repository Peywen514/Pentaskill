import {randomUUID} from 'node:crypto';
import {normalizeEmail} from './auth-core.mjs';

export async function listChangeEmailStatus(db){
  const rows=await db.prepare(`SELECT o.status,o.attempts,o.last_error_code,n.recipient_role,u.name,c.created_at
    FROM coaching_change_email_outbox o JOIN coaching_instructor_change_notices n ON n.change_id=o.change_id AND n.recipient_id=o.recipient_id
    JOIN coaching_instructor_changes c ON c.id=n.change_id JOIN users u ON u.id=n.recipient_id
    ORDER BY c.created_at DESC,c.id,n.recipient_id LIMIT 101`).all();
  return {items:rows.results.slice(0,100).map(r=>({status:r.status,attempts:r.attempts,errorCode:r.last_error_code,recipientRole:r.recipient_role,recipientName:r.name,createdAt:r.created_at})),hasMore:rows.results.length>100};
}

// Synthetic-only harness. This function is deliberately not connected to a scheduler.
export async function processSyntheticChangeEmails(db,env,now=Date.now()){
  if(env.CLOUD_PREVIEW!=='true'||env.COACHING_INSTRUCTOR_CHANGE_ENABLED!=='true'||env.COACHING_EMAIL_ENABLED!=='true'||env.COACHING_CHANGE_EMAIL_TEST_ENABLED!=='true'||typeof env.EMAIL?.send!=='function')return {processed:0,disabled:true};
  let allowed,from,origin;
  try{const addresses=env.COACHING_EMAIL_TEST_RECIPIENTS.split(',');if(!addresses.length||addresses.length>10)throw Error();allowed=new Set(addresses.map(x=>normalizeEmail(x.trim())));from=normalizeEmail(env.COACHING_EMAIL_FROM);const u=new URL(env.COACHING_EMAIL_SITE_ORIGIN);if(u.protocol!=='https:'||u.origin!==env.COACHING_EMAIL_SITE_ORIGIN||!u.hostname.endsWith('.test')||!from.endsWith('.test')||[...allowed].some(x=>!x.endsWith('.test')))throw Error();origin=u.origin}catch{return {processed:0,disabled:true}}
  await db.batch([db.prepare("UPDATE coaching_change_email_outbox SET status='uncertain',last_error_code='CLAIM_EXPIRED',updated_at=? WHERE status='sending' AND lease_until<=?").bind(now,now)]);
  let processed=0;
  for(let i=0;i<10;i++){
    const token=randomUUID();
    const [claim]=await db.batch([db.prepare(`UPDATE coaching_change_email_outbox SET status='sending',claim_token=?,lease_until=?,attempts=attempts+1,updated_at=?
      WHERE (change_id,recipient_id)=(SELECT change_id,recipient_id FROM coaching_change_email_outbox WHERE status='pending' AND next_attempt_at<=? ORDER BY next_attempt_at,change_id,recipient_id LIMIT 1)
      AND status='pending' RETURNING change_id,recipient_id,attempts`).bind(token,now+120000,now,now)]);
    const item=claim.results[0];if(!item)break;processed++;
    const row=await db.prepare(`SELECT n.recipient_role,u.email,u.email_verified,u.active,u.role,c.old_instructor_id
      FROM coaching_instructor_change_notices n JOIN users u ON u.id=n.recipient_id JOIN coaching_instructor_changes c ON c.id=n.change_id
      WHERE n.change_id=? AND n.recipient_id=?`).bind(item.change_id,item.recipient_id).first();
    let recipient='';try{recipient=normalizeEmail(row?.email)}catch{}
    const finish=(state,code,messageId=null,next=now)=>db.prepare("UPDATE coaching_change_email_outbox SET status=?,last_error_code=?,provider_message_id=?,next_attempt_at=?,updated_at=? WHERE change_id=? AND recipient_id=? AND status='sending' AND claim_token=?").bind(state,code,messageId,next,now,item.change_id,item.recipient_id,token);
    if(!row||row.active!==1||row.role!==row.recipient_role||row.email_verified!==1||!allowed.has(recipient)){await db.batch([finish('blocked','RECIPIENT_NOT_APPROVED')]);continue}
    const former=row.recipient_role==='instructor'&&row.old_instructor_id===item.recipient_id;
    const text=(former?'原授課安排有異動，請登入查看詳情。':'個教課程安排有異動，請登入查看詳情。')+'\n'+origin+'/\n';
    let sent;try{sent=await env.EMAIL.send({from,to:recipient,subject:'精五門：個教安排通知',text})}catch(error){const limited=error?.code==='E_RATE_LIMIT_EXCEEDED',state=limited?(item.attempts<3?'pending':'failed'):'uncertain';await db.batch([finish(state,limited?'RATE_LIMIT':'SEND_UNCERTAIN',null,now+300000)]);continue}
    const messageId=typeof sent?.messageId==='string'&&sent.messageId.length>0&&sent.messageId.length<=300?sent.messageId:null;
    await db.batch([finish(messageId?'sent':'uncertain',messageId?null:'MISSING_PROVIDER_ID',messageId)]);
  }
  return {processed,disabled:false};
}
