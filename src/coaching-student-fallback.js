import {createMonthlyCoachingCalendar} from './coaching-monthly-calendar.js';
import {createStudentBookingList} from './coaching-student-booking-list.js';

// Keep confirmed bookings accessible when the separate request service is unavailable.
export function mountStudentBookingFallback(root,request,isCurrent=()=>true){
  const section=document.createElement('section'),notice=document.createElement('p'),title=document.createElement('h3'),list=document.createElement('div'),calendarTitle=document.createElement('h3'),calendar=document.createElement('div'),status=document.createElement('p');
  section.className='panel';notice.textContent='時間意願及講師變更通知暫時無法載入；以下預約與行事曆獨立更新。';title.textContent='我的個教預約';calendarTitle.textContent='我的個教行事曆';status.setAttribute('role','status');status.setAttribute('aria-live','polite');section.append(notice,title,list,status,calendarTitle,calendar);root.append(section);
  const valid=()=>section.isConnected&&isCurrent();let snapshot={bookings:[]};
  const month=createMonthlyCoachingCalendar(calendar,request,{path:'/api/coaching/calendar',isCurrent:valid,legacy:()=>snapshot,labelFor:b=>b.instructorName+' · '+(b.status==='completed'?'已完成':'已預約')});
  const bookings=createStudentBookingList(list,request,{isCurrent:valid,onMessage:message=>{status.textContent=message},onSnapshot:data=>{snapshot=data;month.refreshLegacy()},afterCancel:async()=>{month.refresh()}});
  function refresh(){if(!valid())return;month.refresh();bookings.refresh().catch(()=>{}).finally(()=>{if(valid())setTimeout(refresh,30000)})}refresh();return section;
}
