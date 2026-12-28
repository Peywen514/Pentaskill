// Shared calendar rendering. Entries must already be filtered by the server for the current role.
export function renderCoachingCalendar(root,entries,labelFor,onMonthChange){
  const validTime=value=>Number.isSafeInteger(value)&&Number.isFinite(new Date(value).getTime());
  const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}),clockFormat=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),endFormat=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const parts=value=>Object.fromEntries(dateFormat.formatToParts(new Date(value)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
  if(!root._coachingCalendar){const today=parts(Date.now());root._coachingCalendar={year:today.year,month:today.month};}
  const state=root._coachingCalendar;state.entries=entries;state.labelFor=labelFor;state.onMonthChange=onMonthChange;
  function draw(){
    root.replaceChildren();
    const nav=document.createElement('div'),previous=document.createElement('button'),next=document.createElement('button'),title=document.createElement('strong');
    previous.type=next.type='button';previous.textContent='上個月';next.textContent='下個月';title.textContent=state.year+' 年 '+state.month+' 月';
    const move=delta=>{const d=new Date(Date.UTC(state.year,state.month-1+delta,1));state.year=d.getUTCFullYear();state.month=d.getUTCMonth()+1;if(state.onMonthChange)state.entries=[];draw();state.onMonthChange?.(state.year,state.month)};
    previous.addEventListener('click',()=>move(-1));next.addEventListener('click',()=>move(1));nav.append(previous,' ',title,' ',next);root.append(nav);
    if(state.entries.some(entry=>entry.calendarColors)){const legend=document.createElement('p');legend.textContent='依開始時間分類：上午（紅色）、下午（藍色）、晚上（綠色）｜台北時間';root.append(legend)}
    const byDay=new Map();let hasInvalidStart=false;
    for(const entry of state.entries){if(!validTime(entry.startsAt)){hasInvalidStart=true;continue}const date=parts(entry.startsAt);if(date.year!==state.year||date.month!==state.month)continue;if(!byDay.has(date.day))byDay.set(date.day,[]);byDay.get(date.day).push(entry)}
    if(hasInvalidStart){const warning=document.createElement('p');warning.textContent='部分課程的開始時間無法顯示，請聯絡管理員核對。';warning.setAttribute('role','status');root.append(warning)}
    const grid=document.createElement('div');grid.setAttribute('role','grid');grid.setAttribute('aria-label',title.textContent+'個教行事曆（台北時間）');grid.style.cssText='display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin:12px 0';
    for(const name of ['日','一','二','三','四','五','六']){const header=document.createElement('strong');header.textContent=name;header.setAttribute('role','columnheader');grid.append(header)}
    const first=new Date(Date.UTC(state.year,state.month-1,1)).getUTCDay(),days=new Date(Date.UTC(state.year,state.month,0)).getUTCDate();
    for(let index=0;index<first+days;index++){
      const day=index-first+1,cell=document.createElement('div');cell.setAttribute('role','gridcell');cell.style.cssText='border:1px solid #ddd;border-radius:6px;min-height:48px;padding:4px;overflow-wrap:anywhere';
      if(day>0){const number=document.createElement('strong');number.textContent=String(day);cell.append(number);
        for(const entry of byDay.get(day)??[]){const item=document.createElement('div');const clock=clockFormat.format(new Date(entry.startsAt));const missing=entry.endsAt==null,invalidEnd=missing?!!entry.requiresEndTime:!validTime(entry.endsAt)||entry.endsAt<=entry.startsAt;const end=invalidEnd?'結束時間待核對':missing?'':endFormat.format(new Date(entry.endsAt));const hour=Number(clock.slice(0,2)),period=hour<12?'上午':hour<18?'下午':'晚上';item.textContent=(entry.calendarColors?period+' ':'')+clock+(end?' – '+end:'')+' '+state.labelFor(entry);item.style.fontSize='0.8rem';if(entry.calendarColors)item.style.cssText+=';color:white;border-radius:4px;padding:3px;background:'+(hour<12?'#a52b34':hour<18?'#245da4':'#237345');cell.append(item)}
      }grid.append(cell);
    }
    root.append(grid);
  }
  draw();
}
