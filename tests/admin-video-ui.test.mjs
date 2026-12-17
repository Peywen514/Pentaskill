import test from 'node:test';
import assert from 'node:assert/strict';
import {mountAdminVideo} from '../src/admin-video.js';

test('後台上傳可暫停續傳，綁定失敗可重試，敏感上傳網址不送往綁定 API',async()=>{
  const nodes=new Map();
  class Element{constructor(){this.children=[];this.listeners={};this.value='';this.disabled=false;this.textContent=''}addEventListener(type,fn){this.listeners[type]=fn}append(child){this.children.push(child);if(!this.value)this.value=child.value}replaceChildren(){this.children=[];this.value=''}click(){return this.listeners.click?.()}}
  const document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},createElement:()=>new Element()};
  const node=id=>document.getElementById(id),posts=[];let binds=0,uploadOptions,starts=0,pauses=0;
  const course={id:'course',title:'測試課程',revision:'rev',courseUnits:[{title:'單元',chapters:[{id:'chapter',title:'章節'}]}]};
  const fetch=async(path,options)=>{if(path==='/api/catalog')return {ok:true,json:async()=>({courses:[course]})};if(path.startsWith('/api/course-video/status?'))return {ok:true,json:async()=>({state:'ready',durationSeconds:62})};const body=JSON.parse(options.body);posts.push({path,body});if(path.endsWith('/upload'))return {ok:true,json:async()=>({uploadURL:'https://upload.videodelivery.net/secret',videoId:'0123456789abcdef0123456789abcdef'})};binds++;return binds===1?{ok:false,json:async()=>({error:'暫時失敗'})}:{ok:true,json:async()=>({ok:true})}};
  const createUpload=options=>{uploadOptions=options;return {start(){starts++},async pause(){pauses++}}};
  mountAdminVideo({document,window:{addEventListener(){}},fetch,confirm:()=>true,createUpload});await new Promise(resolve=>setImmediate(resolve));
  node('video-file').files=[{size:250000000}];await node('video-start').click();
  assert.equal(starts,1);assert.equal(posts[0].body.protocol,'tus');assert.equal(node('video-course').disabled,true);
  await node('video-pause').click();assert.equal(pauses,1);node('video-resume').click();assert.equal(starts,2);
  uploadOptions.onSuccess();await new Promise(resolve=>setImmediate(resolve));assert.match(node('video-message').textContent,/綁定未完成/);
  node('video-resume').click();await new Promise(resolve=>setImmediate(resolve));assert.match(node('video-message').textContent,/已上傳並綁定/);
  assert.equal(binds,2);assert.equal(JSON.stringify(posts).includes('videodelivery.net/secret'),false);
  assert.match(node('video-status-message').textContent,/已可播放.*62 秒/);
});

test('暫停與上傳完成同時發生時，完成結果不會被暫停狀態覆蓋',async()=>{
  const nodes=new Map();
  class Element{constructor(){this.children=[];this.listeners={};this.value='';this.textContent=''}addEventListener(type,fn){this.listeners[type]=fn}append(child){this.children.push(child);if(!this.value)this.value=child.value}replaceChildren(){this.children=[];this.value=''}click(){return this.listeners.click?.()}}
  const document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},createElement:()=>new Element()},node=id=>document.getElementById(id);
  let options,finishPause,binds=0;
  const fetch=async path=>path==='/api/catalog'?{ok:true,json:async()=>({courses:[{id:'course',title:'課程',revision:'rev',courseUnits:[{title:'單元',chapters:[{id:'chapter',title:'章節'}]}]}]})}:path.startsWith('/api/course-video/status?')?{ok:true,json:async()=>({state:'processing',durationSeconds:null})}:path.endsWith('/upload')?{ok:true,json:async()=>({uploadURL:'https://upload.videodelivery.net/test',videoId:'0123456789abcdef0123456789abcdef'})}:(binds++,{ok:true,json:async()=>({ok:true})});
  mountAdminVideo({document,window:{addEventListener(){}},fetch,confirm:()=>true,createUpload:value=>{options=value;return {start(){},pause(){return new Promise(resolve=>{finishPause=resolve})}}}});
  await new Promise(resolve=>setImmediate(resolve));node('video-file').files=[{size:100}];await node('video-start').click();
  const pause=node('video-pause').click();options.onSuccess();await new Promise(resolve=>setImmediate(resolve));finishPause();await pause;
  assert.equal(binds,1);assert.match(node('video-message').textContent,/已上傳並綁定/);assert.equal(node('video-resume').disabled,true);
});
