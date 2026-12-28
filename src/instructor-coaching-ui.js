import {createMonthlyCoachingCalendar} from './coaching-monthly-calendar.js';
import {formatCoachingRange,hasCoachingTimeIssue} from './coaching-time.js';
export async function mountInstructorCoaching(panel,request,isCurrent=()=>true){
  let bookings,notifications,changes;
  try{[bookings,notifications,changes]=await Promise.all([request('/api/instructor/coaching/bookings'),request('/api/instructor/coaching/notifications'),request('/api/coaching/instructor-changes').catch(()=>({notices:[]}))])}catch{return}
  if(!panel.isConnected||!isCurrent())return;
  panel.innerHTML='<section data-time-issues aria-label="時間待核對的預約"></section><h3>我的個教行事曆</h3><div data-calendar></div><h3>預約通知</h3><p data-notification-status role="status" aria-live="polite"></p><div data-notifications></div><h3>我的預約</h3><div data-bookings></div>';
  const status=panel.querySelector('[data-notification-status]'),timeIssues=panel.querySelector('[data-time-issues]'),notice=panel.querySelector('[data-notifications]'),list=panel.querySelector('[data-bookings]');
  const calendarController=createMonthlyCoachingCalendar(panel.querySelector('[data-calendar]'),request,{path:'/api/instructor/coaching/calendar',isCurrent,legacy:()=>bookings,labelFor:b=>b.studentName+' · '+({reserved:'已預約',completed:'已完成'}[b.status]??'處理中')});
  const time=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  const originalTime=(start,end)=>{const parts=value=>Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));const date=p=>p.year+' 年 '+Number(p.month)+' 月 '+Number(p.day)+' 日',clock=p=>p.hour+':'+p.minute,a=parts(start);if(!Number.isFinite(end))return date(a)+' '+clock(a);const b=parts(end);return date(a)+' '+clock(a)+'–'+(date(a)===date(b)?'':date(b)+' ')+clock(b)};
  let issuePage=1,issueRequestedPage=1,issueRetryPage=1,issueData=null,issueFallback=false,issueError='',issueVersion=0,issueLoading=false;
  function fallbackIssues(page){const all=bookings.bookings.filter(hasCoachingTimeIssue),pages=Math.ceil(all.length/5),current=Math.min(page,Math.max(1,pages));return {bookings:all.slice((current-1)*5,current*5),page:current,pages,total:all.length}}
  async function loadTimeIssues(page=issuePage){
    const current=++issueVersion;issueRequestedPage=page;issueLoading=true;issueError='';renderTimeIssues();
    try{let result,fallback=false;try{result=await request('/api/instructor/coaching/time-issues?page='+page)}catch(error){if(error.status!==404)throw error;fallback=true;result=fallbackIssues(page)}if(current!==issueVersion||!panel.isConnected||!isCurrent())return;issueFallback=fallback;issueData=result;issuePage=result.page;issueRequestedPage=result.page}
    catch{if(current===issueVersion&&panel.isConnected&&isCurrent()){issueRetryPage=page;issueError='時間待核對清單暫時無法更新，請重試；不能視為沒有異常。'}}
    finally{if(current===issueVersion&&panel.isConnected&&isCurrent()){issueLoading=false;renderTimeIssues()}}
  }
  function renderTimeIssues(){
    timeIssues.replaceChildren();timeIssues.className=issueData?.total?'note warn':'';
    if(issueData?.total){const heading=document.createElement('h3'),intro=document.createElement('p'),entries=document.createElement('ul');heading.textContent='時間待核對';intro.textContent='以下預約的時間需要核對，請聯絡管理員。'+(issueFallback&&bookings.hasMore?'此舊環境僅檢查已載入的 200 筆，其餘紀錄未檢查。':'');timeIssues.append(heading,intro);
      for(const item of issueData.bookings){const row=document.createElement('li');row.textContent=formatCoachingRange(item)+' · '+item.studentName+' · '+({reserved:'已預約',cancelled:'已取消',completed:'已完成'}[item.status]??'處理中');entries.append(row)}timeIssues.append(entries);
      const pager=document.createElement('div'),previous=document.createElement('button'),count=document.createElement('span'),next=document.createElement('button');previous.type=next.type='button';previous.textContent='上一頁';next.textContent='下一頁';previous.disabled=issueLoading||issuePage<=1;next.disabled=issueLoading||issuePage>=issueData.pages;count.setAttribute('role','status');count.setAttribute('aria-live','polite');count.textContent=' 第 '+issuePage+'/'+issueData.pages+' 頁（'+(issueFallback?'已載入 ':'共 ')+issueData.total+' 筆待核對） ';previous.addEventListener('click',()=>loadTimeIssues(issuePage-1));next.addEventListener('click',()=>loadTimeIssues(issuePage+1));pager.append(previous,count,next);timeIssues.append(pager);
    }else if(issueData&&!issueError&&issueFallback&&bookings.hasMore){const note=document.createElement('p');note.textContent='此舊環境僅檢查已載入的 200 筆，其餘紀錄未檢查。';timeIssues.append(note)}
    if(issueLoading&&!issueData){const note=document.createElement('p');note.textContent='正在載入時間待核對清單…';timeIssues.append(note)}
    if(issueError){const note=document.createElement('p'),retry=document.createElement('button');note.setAttribute('role','status');note.textContent=issueError;retry.type='button';retry.textContent='重新載入';retry.addEventListener('click',()=>loadTimeIssues(issueRetryPage));note.append(' ',retry);timeIssues.append(note)}
  }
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
  async function reload(){const current=++version,next=await Promise.all([request('/api/instructor/coaching/bookings'),request('/api/instructor/coaching/notifications'),request('/api/coaching/instructor-changes').catch(()=>({notices:[]}))]);if(current===version&&panel.isConnected&&isCurrent()){[bookings,notifications,changes]=next;render();calendarController.refresh();loadTimeIssues(issueRequestedPage)}}
  render();loadTimeIssues();calendarController.refresh();const refresh=()=>{if(!panel.isConnected||!isCurrent())return;reload().catch(()=>{if(panel.isConnected)status.textContent='暫時無法更新預約，請稍後重試。'}).finally(()=>{if(panel.isConnected&&isCurrent())setTimeout(refresh,30000)})};setTimeout(refresh,30000);
}
