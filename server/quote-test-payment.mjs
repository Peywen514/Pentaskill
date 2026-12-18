// Standalone test-stage logic. Not routed or deployed until end-to-end validation.
import {randomBytes,randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';
import {settings,taipeiDate,checkMacValue,validMac} from './ecpay.mjs';
import {coachingExpiry} from './coaching-credits.mjs';
import {purchaseTermsVersion} from '../src/purchase-terms.js';

export async function createQuoteTestCheckout(db,user,quoteId,env,termsVersion,now=Date.now()){
  const config=settings(env);
  if(termsVersion!==purchaseTermsVersion)throw new AuthError('請閱讀並同意最新購課條款');
  if(typeof quoteId!=='string'||!/^[0-9a-f-]{36}$/i.test(quoteId))throw new AuthError('報價不存在',404);
  const trade='Q'+randomBytes(9).toString('hex').toUpperCase();
  let result,order;
  try{[result]=await db.batch([
    db.prepare(`INSERT INTO quote_test_orders(merchant_trade_no,quote_id,user_id,course_id,course_title,credits,amount,terms_version,accepted_at,status)
      SELECT ?,q.id,q.user_id,q.course_id,q.course_title,q.credits,q.amount,?,?,'pending' FROM coaching_quotes q JOIN users u ON u.id=q.user_id AND u.active=1
      WHERE q.id=? AND q.user_id=? AND q.revoked_at IS NULL AND q.expires_at>? RETURNING *`).bind(trade,termsVersion,now,quoteId,user.id,now)
  ]);order=result.results[0];}catch(error){
    if(!/UNIQUE constraint failed/i.test(String(error.message)))throw error;
    order=await db.prepare("SELECT o.* FROM quote_test_orders o JOIN coaching_quotes q ON q.id=o.quote_id JOIN users u ON u.id=o.user_id AND u.active=1 WHERE o.quote_id=? AND o.user_id=? AND q.revoked_at IS NULL AND q.expires_at>?").bind(quoteId,user.id,now).first();
    if(!order||order.status!=='pending'||order.terms_version!==termsVersion)throw new AuthError('此報價已有訂單，請聯絡管理員確認',409);
  }
  if(!order)throw new AuthError('報價不存在或已失效',404);
  const params={MerchantID:config.merchant,MerchantTradeNo:order.merchant_trade_no,MerchantTradeDate:taipeiDate(order.accepted_at),PaymentType:'aio',TotalAmount:String(order.amount),TradeDesc:'PentaSkill quote',ItemName:String(order.course_title||'PentaSkill coaching').replace(/[#&<>]/g,' ').slice(0,150),ReturnURL:config.origin+'/api/payments/ecpay/quote-notify',ClientBackURL:config.origin+'/#member',ChoosePayment:'ALL',EncryptType:'1'};
  params.CheckMacValue=checkMacValue(params,config.key,config.iv);
  return {action:'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5',fields:params,merchantTradeNo:order.merchant_trade_no};
}

function paymentTime(value,now){
  const m=/^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value??'');
  if(!m)throw new AuthError('付款時間不正確');
  const [,y,mo,d,h,mi,s]=m,stamp=Date.UTC(+y,+mo-1,+d,+h-8,+mi,+s);
  if(!Number.isFinite(stamp)||taipeiDate(stamp)!==value||stamp>now+300000)throw new AuthError('付款時間不正確');
  return stamp;
}

export async function acceptQuoteTestNotification(db,params,env,now=Date.now()){
  const config=settings(env);
  if(!validMac(params,config.key,config.iv)||params.MerchantID!==config.merchant)throw new AuthError('付款通知驗證失敗');
  if(!/^Q[A-F0-9]{18}$/.test(params.MerchantTradeNo??'')||!/^[A-Za-z0-9]{1,30}$/.test(params.TradeNo??'')||!/^[0-9]+$/.test(params.TradeAmt??''))throw new AuthError('付款通知格式不正確');
  const order=await db.prepare('SELECT * FROM quote_test_orders WHERE merchant_trade_no=?').bind(params.MerchantTradeNo).first();
  if(!order||String(order.amount)!==params.TradeAmt)throw new AuthError('付款通知與訂單不符');
  if(params.SimulatePaid==='1'||params.RtnCode!=='1')return {accepted:true,paid:false};
  if(params.SimulatePaid!=='0')throw new AuthError('付款通知格式不正確');
  const paidAt=paymentTime(params.PaymentDate,now);if(paidAt<order.accepted_at-1000)throw new AuthError('付款時間不正確');
  if(order.status==='paid'){if(order.ecpay_trade_no!==params.TradeNo||order.paid_at!==paidAt)throw new AuthError('付款交易不符',409);return {accepted:true,paid:true};}
  const grantId=randomUUID();
  await db.batch([
    db.prepare("UPDATE quote_test_orders SET status='paid',paid_at=?,ecpay_trade_no=? WHERE merchant_trade_no=? AND status='pending'").bind(paidAt,params.TradeNo,order.merchant_trade_no),
    db.prepare("INSERT INTO quote_test_course_entitlements(merchant_trade_no,user_id,course_id,granted_at) SELECT merchant_trade_no,user_id,course_id,paid_at FROM quote_test_orders WHERE merchant_trade_no=? AND status='paid' AND ecpay_trade_no=? AND paid_at=? AND course_id IS NOT NULL ON CONFLICT DO NOTHING").bind(order.merchant_trade_no,params.TradeNo,paidAt),
    db.prepare("INSERT INTO coaching_credit_ledger(id,user_id,kind,quantity,reference_id,reason,created_at) SELECT ?,user_id,'grant',credits,merchant_trade_no,'測試付款核發',paid_at FROM quote_test_orders WHERE merchant_trade_no=? AND status='paid' AND ecpay_trade_no=? AND paid_at=? AND credits>0 ON CONFLICT(kind,reference_id) DO NOTHING").bind(grantId,order.merchant_trade_no,params.TradeNo,paidAt),
    db.prepare("INSERT INTO coaching_credit_lots(grant_id,expires_at) SELECT id,? FROM coaching_credit_ledger WHERE kind='grant' AND reference_id=? ON CONFLICT DO NOTHING").bind(coachingExpiry(paidAt),order.merchant_trade_no)
  ]);
  const settled=await db.prepare('SELECT status,ecpay_trade_no,paid_at FROM quote_test_orders WHERE merchant_trade_no=?').bind(order.merchant_trade_no).first();
  if(!settled||settled.status!=='paid'||settled.ecpay_trade_no!==params.TradeNo||settled.paid_at!==paidAt)throw new AuthError('付款交易狀態衝突',409);
  return {accepted:true,paid:true};
}
