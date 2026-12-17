import {AuthError} from './auth-core.mjs';

// Preserve exact fractions before applying the agreed rounding rule.
function exactAmount(numerator,denominator){return {wholeTwd:Math.floor(numerator/denominator),fractionNumerator:numerator%denominator,fractionDenominator:denominator}}
export function instructorShareExact(receivedTwd){
  if(!Number.isSafeInteger(receivedTwd)||receivedTwd<1||receivedTwd>1000000000)throw new AuthError('實收金額不正確');
  return exactAmount(receivedTwd,5);
}
export function hourlyPayExact(minutes,rateTwd){
  if(!Number.isSafeInteger(minutes)||minutes<1||minutes>44640||!Number.isSafeInteger(rateTwd)||rateTwd<1||rateTwd>1000000000)throw new AuthError('時數或鐘點費率不正確');
  const numerator=minutes*rateTwd;
  if(!Number.isSafeInteger(numerator))throw new AuthError('鐘點費超過可計算範圍');
  return exactAmount(numerator,60);
}
export function roundPayUp(amount){
  if(!amount||!Number.isSafeInteger(amount.wholeTwd)||amount.wholeTwd<0||!Number.isSafeInteger(amount.fractionNumerator)||!Number.isSafeInteger(amount.fractionDenominator)||amount.fractionDenominator<1||amount.fractionNumerator<0||amount.fractionNumerator>=amount.fractionDenominator)throw new AuthError('薪資金額不正確');
  const total=amount.wholeTwd+(amount.fractionNumerator>0?1:0);if(!Number.isSafeInteger(total))throw new AuthError('薪資金額超出可計算範圍');return total;
}
