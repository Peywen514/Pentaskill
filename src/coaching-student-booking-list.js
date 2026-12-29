import {formatCoachingRange} from './coaching-time.js';
export function createStudentBookingList(root,request,{isCurrent=()=>true,onMessage=()=>{},afterCancel=async()=>{},onSnapshot=()=>{}}={}){
  let page=1,pages=0,selected=null,busy=false,queued=false,paged=true,controls=[];const feedback=document.createElement('p');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');root.append(feedback);
  const valid=()=>root.isConnected&&isCurrent();
  function setControls(loading){if(controls.length){controls[0].disabled=loading||page<=1;controls[1].disabled=loading||page>=pages}}
  async function refresh({target=page,focus=true}={}){
    if(busy){if(focus)queued=true;return}busy=true;setControls(true);
    try{
      let result,snapshot;if(paged){const query=new URLSearchParams({page:String(target)});if(focus&&selected)query.set('focus',selected);try{result=await request('/api/coaching/bookings-by-time?'+query)}catch(error){if(error.status!==404)throw error;paged=false}}
      if(!paged){const data=await request('/api/coaching/bookings'),ordered=[...data.bookings].sort((a,b)=>a.startsAt-b.startsAt||a.id.localeCompare(b.id)),index=focus&&selected?ordered.findIndex(item=>item.id===selected):-1;pages=Math.ceil(ordered.length/10);page=index>=0?Math.floor(index/10)+1:Math.min(target,Math.max(1,pages));result={bookings:ordered.slice((page-1)*10,page*10),page,pages,total:ordered.length,legacyHasMore:!!data.hasMore};snapshot=data}
      else snapshot={bookings:result.bookings,hasMore:result.total>result.bookings.length};
      if(!valid())return;onSnapshot(snapshot);page=result.page;pages=result.pages;selected=result.bookings[0]?.id??null;render(result);feedback.textContent='';
    }catch(error){if(valid()){feedback.textContent='預約暫時無法更新，不能視為沒有預約。';const retry=document.createElement('button');retry.type='button';retry.textContent='重新載入預約';retry.onclick=()=>{if(busy)return;retry.disabled=true;refresh({target,focus}).catch(()=>{})};feedback.append(' ',retry)}throw error}finally{busy=false;setControls(false);if(queued&&valid()){queued=false;refresh().catch(()=>{})}}
  }
  function render(result){
    root.replaceChildren();controls=[];if(!result.bookings.length){root.textContent='目前沒有預約。';root.append(feedback);return}
    for(const booking of result.bookings){const row=document.createElement('p');row.textContent=formatCoachingRange(booking)+' · '+booking.instructorName+' · '+({reserved:'已預約',cancelled:'已取消',completed:'已完成'}[booking.status]??'處理中');if(booking.status==='reserved'){const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消預約';cancel.onclick=async()=>{if(!confirm('確定取消這個預約？課前不足 48 小時請聯絡管理員。'))return;cancel.disabled=true;try{await request('/api/coaching/cancel',{method:'POST',data:{id:booking.id}})}catch(error){onMessage(error.message);cancel.disabled=false;return}onMessage('預約已取消。');try{await Promise.all([refresh(),afterCancel()])}catch{onMessage('預約已取消，但畫面暫時無法更新，請稍後重新整理。')}};row.append(' ',cancel)}root.append(row)}
    const pager=document.createElement('div'),previous=document.createElement('button'),label=document.createElement('span'),next=document.createElement('button');previous.type=next.type='button';previous.textContent='上一頁';next.textContent='下一頁';label.textContent=' 第 '+page+'/'+pages+' 頁（共 '+result.total+' 筆，依時間由早到晚） ';label.setAttribute('role','status');label.setAttribute('aria-live','polite');previous.onclick=()=>{if(page>1)refresh({target:page-1,focus:false}).catch(()=>{})};next.onclick=()=>{if(page<pages)refresh({target:page+1,focus:false}).catch(()=>{})};controls=[previous,next];pager.append(previous,label,next);root.append(pager);if(result.legacyHasMore){const note=document.createElement('p');note.textContent='此舊測試環境僅載入 200 筆預約，清單可能不完整。';root.append(note)}root.append(feedback);
  }
  return {refresh};
}
