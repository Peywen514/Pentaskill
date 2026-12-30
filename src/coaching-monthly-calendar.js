import {renderCoachingCalendar} from './coaching-calendar.js';

// The fallback is only for older local previews that do not expose the monthly API.
export function createMonthlyCoachingCalendar(root,request,{path,labelFor,isCurrent=()=>true,legacy=()=>({bookings:[]})}){
  let version=0,unsupported=false,lastSuccess=null;
  const valid=()=>root.isConnected&&isCurrent(),onMonthChange=()=>{refresh()};
  function show(entries,message=''){renderCoachingCalendar(root,entries.map(item=>({...item,calendarColors:true})),labelFor,onMonthChange);if(message){const note=document.createElement('p');note.textContent=message;root.append(note)}}
  function showLegacy(){const data=legacy();show((data.bookings??[]).filter(b=>b.status==='reserved'||b.status==='completed'),data.hasMore?'此舊測試環境僅載入部分預約，行事曆可能不完整。':'此舊測試環境使用預約清單資料。')}
  async function refresh(){
    if(!valid())return;if(!root._coachingCalendar)show([]);if(unsupported){showLegacy();return}
    const state=root._coachingCalendar,month=String(state.year).padStart(4,'0')+'-'+String(state.month).padStart(2,'0'),current=++version,loading=document.createElement('p');loading.textContent='正在載入本月課程…';root.append(loading);
    try{const result=await request(path+'?month='+encodeURIComponent(month));if(current!==version||!valid())return;lastSuccess={month,bookings:result.bookings,hasMore:result.hasMore};show(result.bookings,result.hasMore?'本月課程資料過多，行事曆僅顯示前 1000 筆，請勿視為完整。':'')}
    catch(error){if(current!==version||!valid())return;if(error.status===404){unsupported=true;showLegacy();return}const saved=lastSuccess?.month===month?lastSuccess:null;show(saved?.bookings??[],saved?.hasMore?'本月課程資料過多，行事曆僅顯示前 1000 筆，請勿視為完整。':'');const note=document.createElement('p'),retry=document.createElement('button');note.setAttribute('role','status');note.textContent=saved?'本月課程暫時無法更新，目前顯示上次載入的資料，可能不是最新狀態。':'本月課程暫時無法載入；此畫面不代表沒有課程。';retry.type='button';retry.textContent='重新載入本月課程';retry.addEventListener('click',()=>{if(!valid()||retry.disabled)return;retry.disabled=true;refresh()});note.append(' ',retry);root.append(note)}
  }
  return {refresh,refreshLegacy(){if(unsupported&&valid())showLegacy()}};
}
