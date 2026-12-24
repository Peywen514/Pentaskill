import {renderCoachingCalendar} from './coaching-calendar.js';

// The fallback is only for older local previews that do not expose the monthly API.
export function createMonthlyCoachingCalendar(root,request,{path,labelFor,isCurrent=()=>true,legacy=()=>({bookings:[]})}){
  let version=0,unsupported=false;
  const valid=()=>root.isConnected&&isCurrent(),onMonthChange=()=>{refresh()};
  function show(entries,message=''){renderCoachingCalendar(root,entries.map(item=>({...item,calendarColors:true})),labelFor,onMonthChange);if(message){const note=document.createElement('p');note.textContent=message;root.append(note)}}
  function showLegacy(){const data=legacy();show((data.bookings??[]).filter(b=>b.status==='reserved'||b.status==='completed'),data.hasMore?'此舊測試環境僅載入 200 筆預約，行事曆可能不完整。':'此舊測試環境使用預約清單資料。')}
  async function refresh(){
    if(!valid())return;if(!root._coachingCalendar)show([]);if(unsupported){showLegacy();return}
    const state=root._coachingCalendar,month=String(state.year).padStart(4,'0')+'-'+String(state.month).padStart(2,'0'),current=++version,loading=document.createElement('p');loading.textContent='正在載入本月課程…';root.append(loading);
    try{const result=await request(path+'?month='+encodeURIComponent(month));if(current!==version||!valid())return;show(result.bookings,result.hasMore?'本月課程資料過多，行事曆僅顯示前 1000 筆，請勿視為完整。':'')}
    catch(error){if(current!==version||!valid())return;if(error.status===404){unsupported=true;showLegacy();return}show([],'本月課程暫時無法載入，請稍後重試；此畫面不代表沒有課程。')}
  }
  return {refresh,refreshLegacy(){if(unsupported&&valid())showLegacy()}};
}
