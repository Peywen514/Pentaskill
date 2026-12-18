// Calendar months in Taipei, retaining time of day and clamping month-end dates.
export function coachingExpiry(paidAt){
  if(!Number.isSafeInteger(paidAt))throw new TypeError('invalid payment time');
  const local=new Date(paidAt+8*3600000);
  if(!Number.isFinite(local.getTime()))throw new TypeError('invalid payment time');
  const year=local.getUTCFullYear(),month=local.getUTCMonth()+6,day=local.getUTCDate();
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return Date.UTC(year,month,Math.min(day,last),local.getUTCHours(),local.getUTCMinutes(),local.getUTCSeconds(),local.getUTCMilliseconds())-8*3600000;
}

export async function getOwnCoachingCredits(db,user){
  const rows=await db.prepare('SELECT kind,quantity,reason,created_at FROM coaching_credit_ledger WHERE user_id=? ORDER BY created_at DESC,id DESC').bind(user.id).all();
  let available=0,reserved=0,used=0;
  for(const row of rows.results){
    if(row.kind==='grant'||row.kind==='refund')available+=row.quantity;
    if(row.kind==='reserve'){available-=row.quantity;reserved+=row.quantity;}
    if(row.kind==='release'){available+=row.quantity;reserved-=row.quantity;}
    if(row.kind==='consume'){reserved-=row.quantity;used+=row.quantity;}
    if(row.kind==='refund')used-=row.quantity;
  }
  return {available,reserved,used,records:rows.results.map(r=>({kind:r.kind,quantity:r.quantity,reason:r.reason,createdAt:r.created_at}))};
}
