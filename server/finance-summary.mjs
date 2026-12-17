import {AuthError} from './auth-core.mjs';

// Aggregate only the entries supplied by the finance ledger. Test payments and
// other sources are never read implicitly. Amounts are whole TWD.
export function summarizeFinance(month,entries){
  const validMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
  if(!validMonth(month))throw new AuthError('月份格式不正確');
  if(!Array.isArray(entries))throw new AuthError('財務紀錄格式不正確');
  const result={month,income:0,instructorPayroll:0,employeePayroll:0,otherExpenses:0};
  const fields={income:'income',instructor:'instructorPayroll',employee:'employeePayroll',expense:'otherExpenses'};
  for(const entry of entries){
    if(!entry||!validMonth(entry.month)||!Object.hasOwn(fields,entry.kind)||!Number.isSafeInteger(entry.amount)||entry.amount<0)throw new AuthError('財務紀錄格式不正確');
    if(entry.month!==month)continue;
    const field=fields[entry.kind],total=result[field]+entry.amount;
    if(!Number.isSafeInteger(total))throw new AuthError('財務金額超出可計算範圍');
    result[field]=total;
  }
  const costs=result.instructorPayroll+result.employeePayroll+result.otherExpenses;
  if(!Number.isSafeInteger(costs)||!Number.isSafeInteger(result.income-costs))throw new AuthError('財務金額超出可計算範圍');
  return {...result,surplus:result.income-costs};
}
