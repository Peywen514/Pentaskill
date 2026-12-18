// Calendar months in Taipei, retaining time of day and clamping month-end dates.
function addTaipeiMonths(timestamp,months){
  if(!Number.isSafeInteger(timestamp))throw new TypeError('invalid time');
  const local=new Date(timestamp+8*3600000);
  if(!Number.isFinite(local.getTime()))throw new TypeError('invalid payment time');
  const year=local.getUTCFullYear(),month=local.getUTCMonth()+months,day=local.getUTCDate();
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return Date.UTC(year,month,Math.min(day,last),local.getUTCHours(),local.getUTCMinutes(),local.getUTCSeconds(),local.getUTCMilliseconds())-8*3600000;
}
export function coachingExpiry(paidAt){return addTaipeiMonths(paidAt,6)}

export async function getOwnCoachingCredits(db,user,now=Date.now()){
  const rows=await db.prepare('SELECT kind,quantity,reason,created_at FROM coaching_credit_ledger WHERE user_id=? ORDER BY created_at DESC,id DESC').bind(user.id).all();
  const lots=await db.prepare(`SELECT g.quantity,l.expires_at,
    (SELECT COUNT(*) FROM coaching_credit_allocations a WHERE a.grant_id=g.id AND NOT EXISTS
      (SELECT 1 FROM coaching_credit_ledger r WHERE r.reference_id=a.booking_id AND r.kind IN ('release','refund'))) AS allocated,
    (SELECT COUNT(*) FROM coaching_credit_allocations a WHERE a.grant_id=g.id AND EXISTS
      (SELECT 1 FROM coaching_credit_ledger c WHERE c.reference_id=a.booking_id AND c.kind='consume') AND NOT EXISTS
      (SELECT 1 FROM coaching_credit_ledger r WHERE r.reference_id=a.booking_id AND r.kind='refund')) AS used
    FROM coaching_credit_ledger g LEFT JOIN coaching_credit_lots l ON l.grant_id=g.id WHERE g.kind='grant' AND g.user_id=?`).bind(user.id).all();
  let available=0,reserved=0,used=0,expired=0,expiringSoon=0;
  const reminderUntil=addTaipeiMonths(now,1);
  for(const lot of lots.results){
    if(lot.expires_at===null||lot.allocated>lot.quantity||lot.used>lot.allocated)throw new Error('Incomplete coaching credit lot data');
    const remaining=lot.quantity-lot.allocated;
    if(lot.expires_at>now)available+=remaining;else expired+=remaining;
    reserved+=lot.allocated-lot.used;used+=lot.used;
    if(lot.expires_at>now&&lot.expires_at<=reminderUntil)expiringSoon+=lot.quantity-lot.used;
  }
  return {available,reserved,used,remaining:available+reserved,expiringSoon,expired,records:rows.results.map(r=>({kind:r.kind,quantity:r.quantity,reason:r.reason,createdAt:r.created_at}))};
}
