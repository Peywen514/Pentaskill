import {randomUUID} from 'node:crypto';
import {AuthError} from './auth-core.mjs';
import {summarizeFinance} from './finance-summary.mjs';
import {hourlyPayExact,roundPayUp} from './instructor-pay.mjs';

const validMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
const monthOrThrow=month=>{if(!validMonth(month))throw new AuthError('月份格式不正確');return month};

export async function adminFinance(db,month){
  monthOrThrow(month);
  const rows=await db.prepare("SELECT f.id,f.month,f.kind,f.income_type,f.course_id,f.pay_method,f.worked_minutes,f.hourly_rate,json_extract(c.data,'$.title') AS course_title,f.amount,f.note,f.payee_user_id,u.name AS payee_name,f.created_at,f.voided_at,f.void_reason,EXISTS(SELECT 1 FROM finance_records s WHERE s.source_income_id=f.id AND s.pay_method='share' AND s.voided_at IS NULL) AS share_exists FROM finance_records f LEFT JOIN users u ON u.id=f.payee_user_id LEFT JOIN courses c ON c.id=f.course_id WHERE f.month=? ORDER BY f.created_at DESC,f.id DESC").bind(month).all();
  const incomeByType={recorded:0,individual:0,custom:0,dispatch:0,other:0};
  const active=rows.results.filter(row=>row.voided_at===null);
  for(const row of active)if(row.kind==='income'&&Object.hasOwn(incomeByType,row.income_type)){incomeByType[row.income_type]+=row.amount;if(!Number.isSafeInteger(incomeByType[row.income_type]))throw new AuthError('財務金額超出可計算範圍')}
  return {records:rows.results.map(row=>({id:row.id,month:row.month,kind:row.kind,incomeType:row.income_type,courseId:row.course_id,courseTitle:row.course_title,payMethod:row.pay_method,workedMinutes:row.worked_minutes,hourlyRate:row.hourly_rate,shareExists:!!row.share_exists,amount:row.amount,note:row.note,payeeUserId:row.payee_user_id,payeeName:row.payee_name,createdAt:row.created_at,voidedAt:row.voided_at,voidReason:row.void_reason})),summary:summarizeFinance(month,active),incomeByType};
}

export async function reconcileRecordedShare(db,actor,input,now=Date.now()){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='incomeId')||!validId(input.incomeId))throw new AuthError('收入資料不正確');
  const shareId=randomUUID();
  const [result]=await db.batch([
    db.prepare("INSERT INTO finance_records(id,month,kind,course_id,pay_method,source_income_id,payee_user_id,amount,note,created_by,created_at) SELECT ?,f.month,'instructor',f.course_id,'share',f.id,u.id,(f.amount+4)/5,'錄播課程分潤',?,? FROM finance_records f JOIN courses c ON c.id=f.course_id JOIN users u ON u.id=json_extract(c.data,'$.instructorUserId') WHERE f.id=? AND f.kind='income' AND f.income_type='recorded' AND f.voided_at IS NULL AND c.published=1 AND u.role='instructor' AND u.active=1 AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) ON CONFLICT DO NOTHING RETURNING id").bind(shareId,actor.id,now,input.incomeId,actor.id,actor.email),
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'finance.share-create',shareId,'{}',now)
  ]);
  if(result.results.length)return {created:true};
  const existing=await db.prepare("SELECT 1 AS found FROM finance_records WHERE source_income_id=? AND pay_method='share' AND voided_at IS NULL AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1)").bind(input.incomeId,actor.id,actor.email).first();
  if(existing)return {created:false};
  const live=await db.prepare('SELECT email,role,active FROM users WHERE id=?').bind(actor.id).first();
  if(!live||live.email!==actor.email||live.role!=='admin'||live.active!==1)throw new AuthError('未授權',403);
  throw new AuthError('請確認收入有效、課程已上架並指派啟用講師',409);
}

export async function ownSalary(db,user,month){
  monthOrThrow(month);
  const eligible=await db.prepare("SELECT 1 AS found FROM finance_records WHERE payee_user_id=? AND voided_at IS NULL AND kind IN ('instructor','employee') LIMIT 1").bind(user.id).first();
  const rows=await db.prepare("SELECT f.id,f.month,f.kind,f.pay_method,f.worked_minutes,f.hourly_rate,f.amount,f.note,f.created_at,json_extract(c.data,'$.title') AS course_title FROM finance_records f LEFT JOIN courses c ON c.id=f.course_id WHERE f.payee_user_id=? AND f.month=? AND f.voided_at IS NULL AND f.kind IN ('instructor','employee') ORDER BY f.created_at DESC,f.id DESC").bind(user.id,month).all();
  return {eligible:!!eligible,records:rows.results.map(row=>({id:row.id,month:row.month,kind:row.kind,courseTitle:row.course_title,payMethod:row.pay_method,workedMinutes:row.worked_minutes,hourlyRate:row.hourly_rate,amount:row.amount,note:row.note,createdAt:row.created_at}))};
}

export async function voidFinanceRecord(db,actor,input,now=Date.now()){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['id','reason'].includes(key))||!validId(input.id)||typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>200)throw new AuthError('作廢資料格式不正確');
  const [result]=await db.batch([
    db.prepare("UPDATE finance_records SET voided_at=?,voided_by=?,void_reason=? WHERE id=? AND voided_at IS NULL AND (pay_method IS NULL OR pay_method<>'share') AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(now,actor.id,input.reason.trim(),input.id,actor.id,actor.email),
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'finance.record-void',input.id,'{}',now),
    db.prepare("UPDATE finance_records SET voided_at=?,voided_by=?,void_reason=? WHERE source_income_id=? AND pay_method='share' AND voided_at IS NULL AND EXISTS (SELECT 1 FROM finance_records WHERE id=? AND voided_at=? AND voided_by=?) AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(now,actor.id,'來源收入已作廢',input.id,input.id,now,actor.id,actor.id,actor.email),
    db.prepare("INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,'finance.share-void',id,'{}',? FROM finance_records WHERE source_income_id=? AND pay_method='share' AND voided_at=? AND voided_by=? AND changes()=1").bind(randomUUID(),actor.id,now,input.id,now,actor.id)
  ]);
  if(!result.results.length){const live=await db.prepare('SELECT email,role,active FROM users WHERE id=?').bind(actor.id).first();if(!live||live.email!==actor.email||live.role!=='admin'||live.active!==1)throw new AuthError('未授權',403);throw new AuthError('紀錄不存在或已作廢',409)}
  return {ok:true};
}

export async function addFinanceRecord(db,actor,input,now=Date.now()){
  const allowed=['month','kind','payeeUserId','incomeType','courseId','amount','note','payMethod','workedMinutes','hourlyRate'];
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!allowed.includes(key)))throw new AuthError('財務紀錄格式不正確');
  const {month,kind}=input,note=input.note??'',payee=input.payeeUserId??null,incomeType=input.incomeType??null,courseId=input.courseId??null;
  monthOrThrow(month);
  const hourly=kind==='instructor';let amount=input.amount;
  if(hourly){if(input.payMethod!=='hourly'||Object.hasOwn(input,'amount'))throw new AuthError('講師鐘點費格式不正確');amount=roundPayUp(hourlyPayExact(input.workedMinutes,input.hourlyRate))}
  else if(['payMethod','workedMinutes','hourlyRate'].some(key=>Object.hasOwn(input,key)))throw new AuthError('財務紀錄格式不正確');
  if(!['income','instructor','employee','expense'].includes(kind)||!Number.isSafeInteger(amount)||amount<=0||amount>1000000000||typeof note!=='string'||note.trim().length>200)throw new AuthError('財務紀錄格式不正確');
  const salary=['instructor','employee'].includes(kind);
  if((salary&&!validId(payee))||(!salary&&payee!==null))throw new AuthError('薪資收款人格式不正確');
  if(kind==='income'?!['recorded','individual','custom','dispatch','other'].includes(incomeType):incomeType!==null)throw new AuthError('收入類別不正確');
  if(['income','instructor'].includes(kind)?(courseId!==null&&!validId(courseId)):courseId!==null)throw new AuthError('課程資料不正確');
  const recordId=randomUUID(),shareId=randomUUID();
  const [result,,share]=await db.batch([
    db.prepare("INSERT INTO finance_records(id,month,kind,income_type,course_id,pay_method,worked_minutes,hourly_rate,payee_user_id,amount,note,created_by,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) AND (? IS NULL OR EXISTS (SELECT 1 FROM users WHERE id=? AND (?=0 OR role='instructor'))) AND (? IS NULL OR EXISTS (SELECT 1 FROM courses WHERE id=?)) RETURNING id").bind(recordId,month,kind,incomeType,courseId,hourly?'hourly':null,hourly?input.workedMinutes:null,hourly?input.hourlyRate:null,payee,amount,note.trim(),actor.id,now,actor.id,actor.email,payee,payee,hourly?1:0,courseId,courseId),
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'finance.record-create',recordId,'{}',now),
    db.prepare("INSERT INTO finance_records(id,month,kind,course_id,pay_method,source_income_id,payee_user_id,amount,note,created_by,created_at) SELECT ?,f.month,'instructor',f.course_id,'share',f.id,u.id,(f.amount+4)/5,'錄播課程分潤',?,? FROM finance_records f JOIN courses c ON c.id=f.course_id JOIN users u ON u.id=json_extract(c.data,'$.instructorUserId') WHERE f.id=? AND f.kind='income' AND f.income_type='recorded' AND f.voided_at IS NULL AND c.published=1 AND u.role='instructor' AND u.active=1 AND EXISTS (SELECT 1 FROM users WHERE id=? AND email=? AND role='admin' AND active=1) RETURNING id").bind(shareId,actor.id,now,recordId,actor.id,actor.email),
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomUUID(),actor.id,'finance.share-create',shareId,'{}',now)
  ]);
  if(!result.results.length){
    const live=await db.prepare('SELECT email,role,active FROM users WHERE id=?').bind(actor.id).first();
    if(!live||live.email!==actor.email||live.role!=='admin'||live.active!==1)throw new AuthError('未授權',403);
    throw new AuthError('薪資收款人、講師身分或課程不正確',404);
  }
  return {id:recordId,...(kind==='income'&&incomeType==='recorded'&&courseId?{shareCreated:!!share.results.length}:{})};
}
