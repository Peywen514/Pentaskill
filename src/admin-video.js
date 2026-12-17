import {createResumableUpload} from './tus-upload.js';

export function mountAdminVideo({document,window,fetch,confirm,createUpload=createResumableUpload}){
const el=id=>document.getElementById(id),courseSelect=el('video-course'),chapterSelect=el('video-chapter'),fileInput=el('video-file'),status=el('video-message'),videoStatus=el('video-status-message'),statusButton=el('video-status-check'),startButton=el('video-start'),pauseButton=el('video-pause'),resumeButton=el('video-resume'),resetButton=el('video-reset');
let courses=[],upload=null,pending=null,state='idle',statusRequest=0;
const busy=()=>['preparing','uploading','pausing','binding'].includes(state);
function render(){
  const locked=state!=='idle';courseSelect.disabled=locked;chapterSelect.disabled=locked;fileInput.disabled=locked;startButton.disabled=locked;
  pauseButton.disabled=state!=='uploading';resumeButton.disabled=!['paused','failed','bind-failed'].includes(state);resumeButton.textContent=state==='bind-failed'?'重試綁定':'繼續上傳';resetButton.disabled=busy()||state==='idle';statusButton.disabled=busy();
}
async function api(path,data){
  const response=await fetch(path,data?{method:'POST',headers:{'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(data),cache:'no-store'}:{cache:'no-store'});
  let body;try{body=await response.json()}catch{throw Error('服務回應異常，請重新整理')}
  if(!response.ok)throw Error(body.error||'服務暫時無法使用');return body;
}
function option(parent,value,label){const node=document.createElement('option');node.value=value;node.textContent=label;parent.append(node)}
function clearVideoStatus(){statusRequest++;videoStatus.textContent=''}
function chapters(){clearVideoStatus();chapterSelect.replaceChildren();const course=courses.find(item=>item.id===courseSelect.value);for(const unit of course?.courseUnits??[])for(const chapter of unit.chapters??[])option(chapterSelect,chapter.id,unit.title+' · '+chapter.title)}
async function checkVideoStatus(){
  const courseId=courseSelect.value,chapterId=chapterSelect.value,id=++statusRequest;
  if(!courseId||!chapterId){videoStatus.textContent='請選擇課程與章節。';return}
  videoStatus.textContent='正在查詢影片狀態…';
  try{const params=new URLSearchParams({courseId,chapterId}),result=await api('/api/course-video/status?'+params);if(id!==statusRequest)return;
    const labels={missing:'此章節尚未綁定影片。',processing:'影片處理中，完成後才可播放。',ready:'影片已可播放。',error:'影片處理失敗，請至影片服務檢查。','private-required':'影片未設為私人觀看，請先修正設定。'};
    videoStatus.textContent=(labels[result.state]??'無法確認影片狀態。')+(result.state==='ready'&&Number.isSafeInteger(result.durationSeconds)?' 時長：'+result.durationSeconds+' 秒。':'');
  }catch(error){if(id===statusRequest)videoStatus.textContent='無法查詢影片狀態：'+error.message}
}
async function load(){try{const data=await api('/api/catalog');courses=data.courses.filter(course=>Array.isArray(course.courseUnits));courseSelect.replaceChildren();for(const course of courses)option(courseSelect,course.id,course.title);chapters();if(!courseSelect.value||!chapterSelect.value)status.textContent='請先建立含章節的課程。'}catch(error){status.textContent=error.message}}
async function bind(){state='binding';render();status.textContent='上傳完成，正在綁定章節…';try{await api('/api/course-video/bind',pending);state='done';pending=null;upload=null;status.textContent='影片已上傳並綁定。影片處理完成後才能播放。';void checkVideoStatus()}catch(error){state='bind-failed';status.textContent='上傳完成，但綁定未完成：'+error.message}render()}
startButton.addEventListener('click',async()=>{
  if(state!=='idle')return;const course=courses.find(item=>item.id===courseSelect.value),file=fileInput.files[0],chapterId=chapterSelect.value;
  if(!course||!chapterId||!file){status.textContent='請選擇課程、章節與影片檔案。';return}
  state='preparing';render();status.textContent='正在準備安全上傳…';
  try{
    const result=await api('/api/course-video/upload',{courseId:course.id,chapterId,revision:course.revision,fileSize:file.size,protocol:'tus'});
    pending={courseId:course.id,chapterId,revision:course.revision,videoId:result.videoId};
    upload=createUpload({file,uploadURL:result.uploadURL,onProgress:(sent,total)=>{if(state==='uploading')status.textContent='上傳中 '+Math.min(100,Math.floor(sent/total*100))+'%；請保持此頁開啟。'},onSuccess:()=>{if(state==='uploading'||state==='pausing')void bind()},onError:message=>{if(state==='uploading'){state='failed';status.textContent=message;render()}}});
    state='uploading';render();upload.start();
  }catch(error){state='idle';pending=null;upload=null;status.textContent=error.message;render()}
});
pauseButton.addEventListener('click',async()=>{if(state!=='uploading')return;state='pausing';render();try{await upload.pause();if(state==='pausing'){state='paused';status.textContent='已暫停；請保持此頁開啟，之後可繼續上傳。'}}catch{if(state==='pausing'){state='failed';status.textContent='暫停失敗，請重試。'}}render()});
resumeButton.addEventListener('click',()=>{if(state==='bind-failed'){void bind();return}if(!['paused','failed'].includes(state)||!upload)return;state='uploading';render();status.textContent='正在繼續上傳…';upload.start()});
resetButton.addEventListener('click',()=>{if(busy()||state==='idle')return;if(state!=='done'&&!confirm('放棄此上傳後，需要重新上傳。確定放棄？'))return;state='idle';pending=null;upload=null;fileInput.value='';status.textContent='';render();void load()});
courseSelect.addEventListener('change',chapters);
chapterSelect.addEventListener('change',clearVideoStatus);
statusButton.addEventListener('click',()=>{if(!busy())void checkVideoStatus()});
window.addEventListener('beforeunload',event=>{if(state!=='idle'&&state!=='done'){event.preventDefault();event.returnValue=''}});
render();void load();
}
if(typeof document!=='undefined')mountAdminVideo({document,window,fetch,confirm});
