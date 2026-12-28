// Display uncertain booking times without inventing an end time.
export function formatCoachingRange(booking){
  const valid=value=>Number.isSafeInteger(value)&&Number.isFinite(new Date(value).getTime());
  const format=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  const start=valid(booking.startsAt)?format(booking.startsAt):'開始時間待核對';
  if(booking.endsAt==null)return start+(booking.requiresEndTime?' – 結束時間待核對':'');
  return start+' – '+(valid(booking.endsAt)&&valid(booking.startsAt)&&booking.endsAt>booking.startsAt?format(booking.endsAt):'結束時間待核對');
}
