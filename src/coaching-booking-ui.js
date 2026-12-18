import {renderCoachingCalendar} from './coaching-calendar.js';
// Replaces the demonstration form only when the isolated booking API is enabled.
export async function mountCoachingBooking(root,request,isCurrent=()=>true){
  let slots,bookings;
  try{[slots,bookings]=await Promise.all([request('/api/coaching/slots'),request('/api/coaching/bookings')])}catch{return}
  if(!root.isConnected||!isCurrent())return;
  const section=document.createElement('section');section.className='panel';
  section.innerHTML='<h2>預約個教</h2><p>選擇已開放的時段。預約會保留一堂，課前至少 48 小時可取消。</p><form class="form-grid"><label class="field">講師與時段<select name="slot" required></select></label><label class="field">希望討論的內容<textarea name="topic" minlength="4" maxlength="500" required></textarea></label><button class="button" type="submit">預約並保留一堂</button></form><p role="status" aria-live="polite"></p><h3>我的個教行事曆</h3><div data-calendar></div><h3>我的預約</h3><div data-list></div>';
  const form=section.querySelector('form'),select=form.elements.namedItem('slot'),status=section.querySelector('[role=status]'),list=section.querySelector('[data-list]');
  const time=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  function render(){
    const current=select.selectedOptions[0]?.dataset.key;select.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=slots.slots.length?'請選擇時段':'目前沒有可預約時段';select.append(placeholder);
    slots.slots.forEach((slot,index)=>{const option=document.createElement('option');option.value=String(index);option.dataset.key=slot.instructorId+':'+slot.startsAt;option.textContent=`${slot.instructorName} · ${time(slot.startsAt)}（台北時間）`;select.append(option);if(option.dataset.key===current)select.value=option.value});
    renderCoachingCalendar(section.querySelector('[data-calendar]'),bookings.bookings,b=>b.instructorName+' · '+({reserved:'已預約',cancelled:'已取消',completed:'已完成'}[b.status]??'處理中'));
    list.replaceChildren();if(!bookings.bookings.length){const empty=document.createElement('p');empty.textContent='目前沒有預約。';list.append(empty)}
    for(const booking of bookings.bookings){const row=document.createElement('p'),label=document.createElement('span');label.textContent=`${time(booking.startsAt)} · ${booking.instructorName} · ${{reserved:'已預約',cancelled:'已取消',completed:'已確認上課'}[booking.status]??'處理中'}`;row.append(label);
      if(booking.status==='reserved'){const cancel=document.createElement('button');cancel.type='button';cancel.className='button button-outline button-small';cancel.textContent='取消預約';cancel.addEventListener('click',async()=>{if(!isCurrent()||!confirm('確定取消這個預約？課前不足 48 小時請聯絡管理員。'))return;cancel.disabled=true;try{await request('/api/coaching/cancel',{method:'POST',data:{id:booking.id}});await reload();status.textContent='已取消預約，堂數已釋放。'}catch(error){status.textContent=error.message;cancel.disabled=false}});row.append(' ',cancel)}list.append(row)}
    if(slots.hasMore||bookings.hasMore){const more=document.createElement('p');more.textContent='資料較多，僅顯示最近或最早的 200 筆。';list.append(more)}
  }
  let refreshVersion=0;
  async function reload(){const version=++refreshVersion,next=await Promise.all([request('/api/coaching/slots'),request('/api/coaching/bookings')]);if(version===refreshVersion&&section.isConnected&&isCurrent()){[slots,bookings]=next;render()}}
  form.addEventListener('submit',async event=>{event.preventDefault();const chosen=select.value===''?null:slots.slots[Number(select.value)];if(!chosen||!isCurrent())return;const button=form.querySelector('button');button.disabled=true;try{await request('/api/coaching/reserve',{method:'POST',data:{instructorId:chosen.instructorId,startsAt:chosen.startsAt,topic:form.elements.namedItem('topic').value}});form.reset();await reload();status.textContent='預約已建立，已保留一堂。'}catch(error){status.textContent=error.message}finally{button.disabled=false}});
  render();root.replaceChildren(section);
  const refresh=()=>{if(!section.isConnected||!isCurrent())return;reload().catch(()=>{if(section.isConnected)status.textContent='暫時無法更新預約，請稍後重試。'}).finally(()=>{if(section.isConnected&&isCurrent())setTimeout(refresh,30000)})};
  setTimeout(refresh,30000);
}
