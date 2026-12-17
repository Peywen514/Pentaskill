// Playback URLs and signed tokens stay in memory and are replaced on chapter changes.
export async function mountCoursePlayer(main,courseId,request){
  const page=document.createElement('div');page.className='wrap course-learning';
  page.innerHTML='<a class="text-link" href="#member">← 我的課程</a><h1></h1><p role="status">正在載入課程…</p><div class="course-learning-layout"><section class="panel"><div class="course-player-screen"><div class="course-player-embed"></div><button class="course-fullscreen" type="button" aria-label="切換全螢幕">⛶ 全螢幕</button></div><p class="course-current"></p><div class="course-player-actions"><button type="button" class="button button-outline" data-prev>← 上一章</button><button type="button" class="button button-outline" data-next>下一章 →</button></div></section><aside class="panel"><h2>課程內容</h2><div class="course-player-units"></div></aside></div>';
  main.replaceChildren(page);
  const status=page.querySelector('[role=status]'),screen=page.querySelector('.course-player-screen'),embed=page.querySelector('.course-player-embed'),fullscreen=page.querySelector('.course-fullscreen'),unitsRoot=page.querySelector('.course-player-units'),currentLabel=page.querySelector('.course-current'),previous=page.querySelector('[data-prev]'),next=page.querySelector('[data-next]');
  fullscreen.addEventListener('click',async()=>{try{if(document.fullscreenElement===screen)await document.exitFullscreen();else await screen.requestFullscreen()}catch{status.textContent='此瀏覽器暫時無法開啟全螢幕。'}});
  screen.addEventListener('fullscreenchange',()=>{fullscreen.textContent=document.fullscreenElement===screen?'⛶ 離開全螢幕':'⛶ 全螢幕'});
  let course;
  try{course=await request('/api/course-video/outline',{method:'POST',data:{courseId}})}catch(error){if(page.isConnected)status.textContent=error.message;return}
  if(!page.isConnected)return;
  if(!/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(course.playerHost)){status.textContent='影片播放設定不正確。';return}
  page.querySelector('h1').textContent=course.title;
  const chapters=[],unitViews=[];
  function setOpen(view,open){view.section.classList.toggle('open',open);view.trigger.setAttribute('aria-expanded',String(open));view.content.inert=!open}
  for(const [unitIndex,unit] of course.units.entries()){
    const section=document.createElement('div'),trigger=document.createElement('button'),fill=document.createElement('span'),number=document.createElement('span'),name=document.createElement('span'),arrow=document.createElement('span'),content=document.createElement('div'),inner=document.createElement('div'),panel=document.createElement('div');
    section.className='learning-unit';trigger.type='button';trigger.className='learning-unit-trigger';trigger.setAttribute('aria-controls',`course-unit-${unitIndex}`);fill.className='learning-unit-fill';fill.setAttribute('aria-hidden','true');number.className='learning-unit-number';number.textContent=String(unitIndex+1).padStart(2,'0');name.className='learning-unit-name';name.textContent=unit.title;arrow.className='learning-unit-arrow';arrow.textContent='⌄';arrow.setAttribute('aria-hidden','true');trigger.append(fill,number,name,arrow);
    content.className='learning-unit-chapters';content.id=`course-unit-${unitIndex}`;inner.className='learning-unit-inner';panel.className='learning-unit-panel';inner.append(panel);content.append(inner);section.append(trigger,content);
    const view={section,trigger,content,name,title:unit.title};unitViews.push(view);setOpen(view,false);
    trigger.addEventListener('click',()=>{const open=trigger.getAttribute('aria-expanded')!=='true';for(const item of unitViews)setOpen(item,false);setOpen(view,open)});
    for(const [chapterIndex,chapter] of unit.chapters.entries()){
      const button=document.createElement('button');button.type='button';button.className='course-chapter';button.style.setProperty('--i',String(chapterIndex));button.textContent=`第 ${chapterIndex+1} 章 · ${chapter.title}`;
      const index=chapters.length;chapters.push({id:chapter.id,label:button.textContent,chapterTitle:chapter.title,unit:unit.title,button,view});button.addEventListener('click',()=>{select(index);setOpen(view,false)});panel.append(button);
    }
    unitsRoot.append(section);
  }
  if(!chapters.length){status.textContent='目前沒有可觀看的章節。';previous.disabled=next.disabled=true;return}
  let current=0,requestVersion=0;
  async function select(index){
    if(index<0||index>=chapters.length)return;
    current=index;const chapter=chapters[index],version=++requestVersion;
    for(const item of chapters)item.button.setAttribute('aria-current',String(item===chapter));
    for(const view of unitViews)view.name.textContent=view===chapter.view?`${view.title} · ${chapter.chapterTitle}`:view.title;
    currentLabel.textContent=`${chapter.unit} · ${chapter.label}`;previous.disabled=index===0;next.disabled=index===chapters.length-1;
    embed.replaceChildren();status.textContent='正在確認影片觀看權限…';
    try{
      const result=await request('/api/course-video',{method:'POST',data:{courseId,chapterId:chapter.id}});
      if(!page.isConnected||version!==requestVersion)return;
      if(typeof result.token!=='string'||!/^[A-Za-z0-9._-]+$/.test(result.token))throw Error('影片播放憑證不正確');
      const frame=document.createElement('iframe');frame.title=chapter.label;frame.src=`https://${course.playerHost}/${result.token}/iframe`;frame.allow='accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';frame.allowFullscreen=true;frame.referrerPolicy='no-referrer';embed.append(frame);status.textContent='播放器載入中；如無法播放，請稍後再試。';
    }catch(error){if(page.isConnected&&version===requestVersion)status.textContent=error.message||'影片暫時無法播放，請稍後再試。'}
  }
  previous.addEventListener('click',()=>select(current-1));next.addEventListener('click',()=>select(current+1));select(0);
}
