import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCoursePlayer} from '../src/course-player.js';

test('選取章節會重新取得憑證，較慢的舊回應不會覆蓋新影片',async()=>{
  class Element{
    constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.isConnected=true;this.listeners={};this.disabled=false;this.style={setProperty(){}};this.classList={toggle(){}}}
    set innerHTML(value){this.nodes=Object.fromEntries(['[role=status]','.course-player-screen','.course-player-embed','.course-fullscreen','.course-player-units','.course-current','[data-prev]','[data-next]','h1'].map(key=>[key,new Element(key)]))}
    querySelector(key){return this.nodes[key]}
    append(...children){this.children.push(...children)}
    replaceChildren(...children){this.children=children}
    addEventListener(type,listener){this.listeners[type]=listener}
    setAttribute(key,value){this.attributes[key]=value}
    getAttribute(key){return this.attributes[key]}
    click(){return this.listeners.click?.()}
  }
  const previousDocument=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag)};
  try{
    const root=new Element('main'),calls=[];
    const request=async(path,options)=>{
      if(path.endsWith('/outline'))return {title:'測試課程',playerHost:'customer-test.cloudflarestream.com',units:[{id:'u',title:'單元',chapters:[{id:'one',title:'第一章'},{id:'two',title:'第二章'}]}]};
      return new Promise((resolve,reject)=>calls.push({chapterId:options.data.chapterId,resolve,reject}));
    };
    await mountCoursePlayer(root,'course',request);
    const page=root.children[0],section=page.querySelector('.course-player-units').children[0],trigger=section.children[0],content=section.children[1],panel=content.children[0].children[0],first=panel.children[0],second=panel.children[1],screen=page.querySelector('.course-player-embed');
    const fullscreenScreen=page.querySelector('.course-player-screen'),fullscreen=page.querySelector('.course-fullscreen');
    fullscreenScreen.requestFullscreen=async()=>{globalThis.document.fullscreenElement=fullscreenScreen;fullscreenScreen.listeners.fullscreenchange()};
    globalThis.document.exitFullscreen=async()=>{globalThis.document.fullscreenElement=null;fullscreenScreen.listeners.fullscreenchange()};
    await fullscreen.click();assert.equal(fullscreen.textContent,'⛶ 離開全螢幕');await fullscreen.click();assert.equal(fullscreen.textContent,'⛶ 全螢幕');
    assert.equal(content.inert,true);trigger.click();assert.equal(content.inert,false);assert.equal(trigger.attributes['aria-expanded'],'true');
    assert.equal(calls[0].chapterId,'one');second.click();assert.equal(calls[1].chapterId,'two');
    calls[1].resolve({token:'second.token'});await new Promise(resolve=>setImmediate(resolve));
    assert.equal(screen.children[0].src,'https://customer-test.cloudflarestream.com/second.token/iframe');
    assert.equal(screen.children[0].allowFullscreen,true);assert.equal(second.attributes['aria-current'],'true');assert.equal(content.inert,true);
    calls[0].resolve({token:'stale.token'});await new Promise(resolve=>setImmediate(resolve));
    assert.equal(screen.children[0].src,'https://customer-test.cloudflarestream.com/second.token/iframe');
    first.click();calls[2].reject(Error('尚未取得課程觀看權限'));await new Promise(resolve=>setImmediate(resolve));
    assert.equal(screen.children.length,0);assert.match(page.querySelector('[role=status]').textContent,/權限/);
  }finally{globalThis.document=previousDocument}
});
