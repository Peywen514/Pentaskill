import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmPurchase} from '../src/purchase-dialog.js';

test('購課確認預設聚焦取消，Esc 不會確認，確定僅回傳一次',async()=>{
  const prior={document:globalThis.document,matchMedia:globalThis.matchMedia,requestAnimationFrame:globalThis.requestAnimationFrame};
  let dialog,restored=0,cancelFocus=0;
  try{
    globalThis.matchMedia=()=>({matches:true});globalThis.requestAnimationFrame=fn=>fn();
    const previous={isConnected:true,focus(){restored++}};
    globalThis.document={activeElement:previous,body:{append(){}},createElement(){const handlers={},p={},cancel={focus(){cancelFocus++}},terms={style:{}},agree={checked:false,addEventListener(name,fn){this.change=fn}},confirm={disabled:true};dialog={handlers,p,agree,confirm,open:false,style:{},classList:{add(){},remove(){}},setAttribute(){},set innerHTML(value){},querySelector(selector){return selector==='p'?p:selector==='.purchase-terms'?terms:selector==='[data-terms-agree]'?agree:selector==='[data-choice="confirm"]'?confirm:cancel},addEventListener(name,fn){handlers[name]=fn},showModal(){this.open=true},close(){this.open=false},remove(){},getBoundingClientRect(){return {left:10,right:20,top:10,bottom:20}}};return dialog}};
    const cancelled=confirmPurchase({title:'測試課程',amount:'NT$ 100'});assert.equal(cancelFocus,1);assert.match(dialog.p.textContent,/測試課程/);
    let prevented=false;dialog.handlers.cancel({preventDefault(){prevented=true}});assert.equal(await cancelled,false);assert.equal(prevented,true);assert.equal(restored,1);
    const confirmed=confirmPurchase({title:'測試課程',amount:'NT$ 100'});const event={target:{closest:()=>({dataset:{choice:'confirm'}})}};dialog.handlers.click(event);assert.equal(dialog.open,true);assert.equal(dialog.confirm.disabled,true);dialog.agree.checked=true;dialog.agree.change();assert.equal(dialog.confirm.disabled,false);dialog.handlers.click(event);dialog.handlers.click(event);assert.equal(await confirmed,true);assert.equal(restored,2);
    const backdrop=confirmPurchase({title:'測試課程',amount:'NT$ 100'});dialog.closest=()=>null;dialog.handlers.click({target:dialog,clientX:0,clientY:0});assert.equal(await backdrop,false);
  }finally{for(const [key,value] of Object.entries(prior)){if(value===undefined)delete globalThis[key];else globalThis[key]=value}}
});
