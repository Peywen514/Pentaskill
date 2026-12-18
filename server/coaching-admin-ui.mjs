export const coachingAdminPanel=`<section id="coaching-management"><h2>個教排班與預約</h2><p>僅供隔離測試。時段使用台北時間，每堂 60 分鐘；確認上課須由管理員核對，系統不會自動判定出席。</p><form id="coaching-slot-form"><label>講師<select name="instructorId" required><option value="">載入中</option></select></label><label>開放時段（台北時間）<input type="datetime-local" name="startsAt" step="3600" required></label><button type="submit">開放時段</button><output id="coaching-message" aria-live="polite"></output></form><h3>個教行事曆</h3><div id="coaching-calendar"></div><h3>預約通知</h3><div id="coaching-notifications">載入中…</div><h3>已設定時段</h3><div id="coaching-slots">載入中…</div><h3>學員預約</h3><div id="coaching-bookings">載入中…</div></section><script src="/coaching-admin-ui.js" defer></script>`;
export const coachingAdminJs=String.raw`(()=>{
  const form=document.querySelector('#coaching-slot-form'),output=document.querySelector('#coaching-message'),slots=document.querySelector('#coaching-slots'),bookings=document.querySelector('#coaching-bookings'),notifications=document.querySelector('#coaching-notifications'),calendar=document.querySelector('#coaching-calendar'),select=form.elements.namedItem('instructorId');
  const api=async(path,options)=>{const response=await fetch(path,{cache:'no-store',...options});const body=await response.json();if(!response.ok)throw Error(body.error||'操作失敗');return body};
  const post=data=>({method:'POST',headers:{'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(data)});
  const time=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  function action(label,handler){const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',async()=>{button.disabled=true;try{await handler();await load();output.textContent='已更新。'}catch(error){output.textContent=error.message;button.disabled=false}});return button}
  let version=0;
  async function load(){
    const current=++version,[people,slotData,bookingData,notificationData,calendarModule]=await Promise.all([api('/api/finance/people'),api('/api/coaching/slots'),api('/api/coaching/bookings'),api('/api/coaching/notifications'),import('/coaching-calendar.js')]);if(current!==version||!form.isConnected)return;
    calendarModule.renderCoachingCalendar(calendar,bookingData.bookings,b=>b.studentName+' / '+b.instructorName+' · '+({reserved:'已預約',cancelled:'已取消',completed:'已完成'}[b.status]||'處理中'));
    notifications.replaceChildren();if(!notificationData.notifications.length)notifications.textContent='目前沒有通知。';
    for(const n of notificationData.notifications){const row=document.createElement('p'),label=document.createElement('span');label.textContent=(n.readAt?'':'未讀 · ')+(n.event==='reserved'?'新預約':'取消預約')+' · '+n.studentName+' / '+n.instructorName+' · '+time(n.startsAt);row.append(label);if(!n.readAt)row.append(' ',action('標記已讀',()=>api('/api/coaching/notification-read',post({id:n.id}))));notifications.append(row)}
    const old=select.value;select.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='請選擇講師';select.append(placeholder);
    for(const person of people.people.filter(p=>p.role==='instructor'&&p.active)){const option=document.createElement('option');option.value=person.id;option.textContent=person.name;select.append(option)}select.value=old;
    slots.replaceChildren();if(!slotData.slots.length)slots.textContent='目前沒有時段。';
    for(const slot of slotData.slots){const row=document.createElement('p'),label=document.createElement('span');label.textContent=slot.instructorName+' · '+time(slot.startsAt)+' · '+(slot.booked?'已預約':slot.enabled?'開放':'關閉');row.append(label);
      if(!slot.booked){const enabled=!slot.enabled;const btn=action(enabled?'重新開放':'關閉時段',()=>api('/api/coaching/slot',post({instructorId:slot.instructorId,startsAt:slot.startsAt,enabled})));row.append(' ',btn)}slots.append(row)}
    bookings.replaceChildren();if(!bookingData.bookings.length)bookings.textContent='目前沒有預約。';
    for(const b of bookingData.bookings){const row=document.createElement('p'),label=document.createElement('span');label.textContent=time(b.startsAt)+' · '+b.studentName+' / '+b.instructorName+' · '+({reserved:'已預約',cancelled:'已取消',completed:'已確認上課'}[b.status]||'未知')+(b.refunded?' · 已退還堂數':'');row.append(label);
      if(b.status==='reserved'){const btn=action('確認已上課',()=>{const reason=prompt('請輸入確認上課的依據');if(!reason||!reason.trim())throw Error('請輸入確認依據');return api('/api/coaching/complete',post({id:b.id,reason}))});btn.disabled=Date.now()<b.startsAt+3600000;row.append(' ',btn)}
      if(b.status==='completed'&&!b.refunded){const btn=action('退還堂數',()=>{const reason=prompt('請輸入退還堂數的原因');if(!reason||!reason.trim())throw Error('請輸入退還原因');return api('/api/coaching/refund',post({id:b.id,reason}))});row.append(' ',btn)}bookings.append(row)}
    if(slotData.hasMore||bookingData.hasMore)output.textContent='資料較多，僅顯示前 200 筆。';
  }
  form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('button'),value=form.elements.namedItem('startsAt').value;
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(value)){output.textContent='請選擇整點時段。';return}button.disabled=true;
    try{await api('/api/coaching/slot',post({instructorId:select.value,startsAt:Date.parse(value+':00+08:00'),enabled:true}));await load();output.textContent='時段已開放。'}catch(error){output.textContent=error.message}finally{button.disabled=false}});
  load().catch(error=>{output.textContent='無法載入個教管理：'+error.message});
  const refresh=()=>{if(!form.isConnected)return;load().catch(()=>{output.textContent='暫時無法更新個教資料，請稍後重試。'}).finally(()=>{if(form.isConnected)setTimeout(refresh,30000)})};setTimeout(refresh,30000);
})();`;
