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
