import {createMonthlyCoachingCalendar} from './coaching-monthly-calendar.js';
import {formatCoachingRange} from './coaching-time.js';
export async function mountInstructorCoaching(panel,request,isCurrent=()=>true){
  let bookings,notifications,changes;
  try{[bookings,notifications,changes]=await Promise.all([request('/api/instructor/coaching/bookings'),request('/api/instructor/coaching/notifications'),request('/api/coaching/instructor-changes').catch(()=>({notices:[]}))])}catch{return}
  if(!panel.isConnected||!isCurrent())return;
  panel.innerHTML='<h3>我的個教行事曆</h3><div data-calendar></div><h3>預約通知</h3><p role="status" aria-live="polite"></p><div data-notifications></div><h3>我的預約</h3><div data-bookings></div>';
  const status=panel.querySelector('[role=status]'),notice=panel.querySelector('[data-notifications]'),list=panel.querySelector('[data-bookings]');
  const calendarController=createMonthlyCoachingCalendar(panel.querySelector('[data-calendar]'),request,{path:'/api/instructor/coaching/calendar',isCurrent,legacy:()=>bookings,labelFor:b=>b.studentName+' · '+({reserved:'已預約',completed:'已完成'}[b.status]??'處理中')});
  const time=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  const originalTime=(start,end)=>{const parts=value=>Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));const date=p=>p.year+' 年 '+Number(p.month)+' 月 '+Number(p.day)+' 日',clock=p=>p.hour+':'+p.minute,a=parts(start);if(!Number.isFinite(end))return date(a)+' '+clock(a);const b=parts(end);return date(a)+' '+clock(a)+'–'+(date(a)===date(b)?'':date(b)+' ')+clock(b)};
  function render(){
    notice.replaceChildren();if(!notifications.notifications.length&&!changes.notices.length)notice.textContent='目前沒有通知。';
    for(const n of changes.notices){const row=document.createElement('p'),text=document.createElement('span');text.textContent=(n.id?(n.readAt?'已讀 · ':'未讀 · '):'')+(n.formerInstructor?(Number.isFinite(n.startsAt)?originalTime(n.startsAt,n.endsAt)+' · ':'')+(n.studentName?'學員：'+n.studentName+' · ':'')+'原授課安排因講師異動或其他原因等取消':'講師變更 · '+n.studentName+' · '+time(n.startsAt)+' · '+n.oldInstructor+' → '+n.newInstructor);row.append(text);if(n.id&&!n.readAt){const button=document.createElement('button');button.type='button';button.textContent='標記已讀';button.addEventListener('click',async()=>{button.disabled=true;++version;try{await request('/api/coaching/instructor-change-read',{method:'POST',data:{id:n.id}});await reload()}catch(error){status.textContent=error.message;button.disabled=false}});row.append(' ',button)}notice.append(row)}
    for(const n of notifications.notifications){const row=document.createElement('p'),text=document.createElement('span');text.textContent=(n.readAt?'':'未讀 · ')+(n.event==='reserved'?'新預約':'取消預約')+' · '+n.studentName+' · '+time(n.startsAt);row.append(text);
      if(!n.readAt){const button=document.createElement('button');button.type='button';button.textContent='標記已讀';button.addEventListener('click',async()=>{button.disabled=true;try{await request('/api/instructor/coaching/notification-read',{method:'POST',data:{id:n.id}});await reload()}catch(error){status.textContent=error.message;button.disabled=false}});row.append(' ',button)}notice.append(row)}
    list.replaceChildren();if(!bookings.bookings.length)list.textContent='目前沒有預約。';
    for(const b of bookings.bookings){const row=document.createElement('p');row.textContent=formatCoachingRange(b)+' · '+b.studentName+' · '+({reserved:'已預約',cancelled:'已取消',completed:'已完成'}[b.status]??'處理中');list.append(row)}
    if(bookings.hasMore||notifications.hasMore){const more=document.createElement('p');more.textContent='資料較多，僅顯示近期紀錄。';list.append(more)}
  }
  let version=0;
  async function reload(){const current=++version,next=await Promise.all([request('/api/instructor/coaching/bookings'),request('/api/instructor/coaching/notifications'),request('/api/coaching/instructor-changes').catch(()=>({notices:[]}))]);if(current===version&&panel.isConnected&&isCurrent()){[bookings,notifications,changes]=next;render();calendarController.refresh()}}
  render();calendarController.refresh();const refresh=()=>{if(!panel.isConnected||!isCurrent())return;reload().catch(()=>{if(panel.isConnected)status.textContent='暫時無法更新預約，請稍後重試。'}).finally(()=>{if(panel.isConnected&&isCurrent())setTimeout(refresh,30000)})};setTimeout(refresh,30000);
}
