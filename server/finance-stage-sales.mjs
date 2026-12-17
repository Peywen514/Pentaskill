import {AuthError} from './auth-core.mjs';

// Explicitly stage-only: this reads the payment system, never writes finance ledger entries.
export async function stageSales(db,month,env){
  if(env.FINANCE_ENABLED!=='true'||env.FINANCE_TEST_SALES_ENABLED!=='true'||env.ECPAY_MODE!=='stage')throw new AuthError('測試銷售統計尚未開放',503);
  if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw new AuthError('月份格式不正確');
  const [year,m]=month.split('-').map(Number),start=Date.UTC(year,m-1,1)-8*3600000,end=Date.UTC(year,m,1)-8*3600000;
  const rows=await db.prepare("SELECT course_id,MAX(course_title) AS title,COUNT(*) AS sales_count,SUM(amount) AS amount FROM payment_orders WHERE status='paid' AND paid_at>=? AND paid_at<? GROUP BY course_id ORDER BY course_id").bind(start,end).all();
  if(rows.results.some(row=>!Number.isSafeInteger(row.sales_count)||!Number.isSafeInteger(row.amount)))throw new AuthError('測試銷售金額超出可計算範圍');
  return {month,environment:'stage',courses:rows.results.map(row=>({courseId:row.course_id,title:row.title,count:row.sales_count,amount:row.amount}))};
}
