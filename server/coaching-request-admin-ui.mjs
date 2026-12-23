export const coachingRequestAdminJs=String.raw`(()=>{
  const root=document.querySelector('#coaching-requests');if(!root)return;
  const api=async(path,body)=>{const options=body?{method:'POST',headers:{'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)}:{};const response=await fetch(path,{...options,cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'操作失敗');return data};
  const labels={morning:'上午 10:00–12:00',afternoon:'下午 13:00–18:00',evening:'晚上 18:00–22:00'};
  // datetime-local values are wall-clock values; always use Taipei rather than the device time zone.
  const taipeiMinute=timestamp=>new Date(timestamp+8*3600000).toISOString().slice(0,16);
  let timer,refreshArchive=()=>{};document.addEventListener('coaching-requests-updated',event=>{if(root.isConnected&&Array.isArray(event.detail?.requests))refreshArchive(event.detail)});
  async function load(){
    let [data,people]=await Promise.all([api('/api/coaching/requests'),api('/api/finance/people')]);root.replaceChildren();
    const status=document.createElement('p'),filter=document.createElement('select'),pending=document.createElement('div'),archive=document.createElement('div');
    filter.add(new Option('全部講師（含未安排）','all'));filter.add(new Option('尚未安排','none'));for(const person of people.people.filter(p=>p.role==='instructor'&&p.active))filter.add(new Option(person.name,person.id));
    const heading=document.createElement('h3');heading.textContent='已確認備查';root.append(filter,pending,heading,archive,status);
    function display(archiveOnly=false){if(!archiveOnly)pending.replaceChildren();archive.replaceChildren();const chosen=filter.value;
      for(const item of data.requests){if(chosen==='none'&&item.instructorId||chosen!=='all'&&chosen!=='none'&&item.instructorId!==chosen)continue;
        const row=document.createElement('div'),summary=document.createElement('p');row.style.cssText='border-bottom:1px solid #ddd;padding:12px 0';summary.textContent=item.studentName+' · '+item.preferences.map(p=>p.day+' '+labels[p.period]).join('、')+(item.topic?' · '+item.topic:'');row.append(summary);
        if(item.status==='confirmed'){const detail=document.createElement('p');detail.textContent=(item.bookingStatus==='cancelled'?'已取消 · ':'')+new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'short'}).format(item.startsAt)+' – '+new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'short'}).format(item.endsAt)+' · '+item.instructorName;row.append(detail);archive.append(row);continue}
        if(item.status!=='pending'||archiveOnly)continue;const teacher=document.createElement('select'),stage=document.createElement('select'),save=document.createElement('button'),start=document.createElement('input'),end=document.createElement('input'),confirm=document.createElement('button');
        teacher.add(new Option('請選擇講師',''));for(const person of people.people.filter(p=>p.role==='instructor'&&p.active))teacher.add(new Option(person.name,person.id));teacher.value=item.instructorId||'';teacher.setAttribute('aria-label','安排講師');teacher.style.cssText='width:230px;max-width:100%;box-sizing:border-box';stage.add(new Option('未確認','unconfirmed'));stage.add(new Option('確認中','in_progress'));stage.add(new Option('已確認','agreed'));stage.value=item.stage;
        save.type=confirm.type='button';save.textContent='儲存安排';confirm.textContent='確認課程並保留一堂';start.type=end.type='datetime-local';start.style.cssText=end.style.cssText='width:230px;max-width:100%;box-sizing:border-box';start.setAttribute('aria-label','實際開始時間（台北時間）');end.setAttribute('aria-label','實際結束時間（台北時間）');
        const updateMinimum=()=>{const nextMinute=Math.floor(Date.now()/60000)*60000+60000;start.min=taipeiMinute(nextMinute);const selected=Date.parse(start.value+':00+08:00');end.min=taipeiMinute(Number.isFinite(selected)?Math.max(nextMinute,selected+60000):nextMinute)};
        updateMinimum();start.addEventListener('focus',updateMinimum);end.addEventListener('focus',updateMinimum);start.addEventListener('change',updateMinimum);
        const updateLock=()=>{const locked=save.disabled||item.stage!=='agreed'||stage.value!=='agreed'||!item.instructorId||teacher.value!==item.instructorId;start.disabled=end.disabled=confirm.disabled=locked};
        stage.addEventListener('change',updateLock);teacher.addEventListener('change',updateLock);updateLock();
        save.onclick=async()=>{const instructorId=teacher.value||null,selectedStage=stage.value;save.disabled=true;updateLock();try{await api('/api/coaching/request-assign',{id:item.id,instructorId,stage:selectedStage});status.textContent=selectedStage==='agreed'?'已儲存雙方確認；請填入時間並按確認課程，預約才會成立。':'已儲存安排。';item.instructorId=instructorId;item.stage=selectedStage}catch(e){status.textContent=e.message}finally{save.disabled=false;updateLock()}};
        stage.setAttribute('aria-label','安排狀態');
        confirm.onclick=async()=>{if(!item.instructorId||teacher.value!==item.instructorId){status.textContent='請先選擇講師並儲存安排。';return}if(!start.value||!end.value){status.textContent='請填寫實際開始與結束時間。';return}updateMinimum();if(!start.checkValidity()||!end.checkValidity()){status.textContent='請選擇尚未發生的開始時間，結束時間須晚於開始時間。';return}confirm.disabled=true;try{await api('/api/coaching/request-confirm',{id:item.id,startsAt:Date.parse(start.value+':00+08:00'),endsAt:Date.parse(end.value+':00+08:00')});await load();document.dispatchEvent(new Event('coaching-bookings-changed'))}catch(e){status.textContent=e.message;confirm.disabled=false}};
        const a=document.createElement('label'),b=document.createElement('label'),teacherLabel=document.createElement('label'),hint=document.createElement('p');hint.textContent='與學員及講師確認後，選擇「已確認」並儲存安排；填妥時間並確認課程後，預約才會成立並保留一堂。';teacherLabel.textContent='安排講師';teacherLabel.append(teacher);a.textContent='實際開始時間（台北）';a.append(start);b.textContent='實際結束時間（台北）';b.append(end);row.append(teacherLabel,stage,' ',save,hint,a,b,confirm);pending.append(row);
      }
      if(!archiveOnly&&!pending.children.length)pending.textContent='沒有符合的待處理意願。';if(!archive.children.length)archive.textContent='目前沒有已確認課程。';
    }refreshArchive=next=>{data=next;display(true)};filter.onchange=()=>display();display();
  }
  load().catch(()=>{root.textContent='時間意願暫時無法載入。'});timer=setInterval(()=>{if(!root.isConnected)clearInterval(timer)},30000);
})();`;
