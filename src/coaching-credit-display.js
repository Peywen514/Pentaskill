export function coachingCreditSummary(data){
  const valid=n=>Number.isSafeInteger(n)&&n>=0;
  if(!data||!valid(data.available)||!valid(data.used))return '堂數暫時無法載入，請稍後再試。';
  let remaining=data.remaining;
  // Older isolated preview servers return the two components, not their sum.
  if(remaining===undefined&&valid(data.reserved))remaining=data.available+data.reserved;
  if(!valid(remaining))return '堂數暫時無法載入，請稍後再試。';
  return `可預約 ${data.available} 堂 · 已使用 ${data.used} 堂 · 剩餘 ${remaining} 堂`;
}
