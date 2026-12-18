import test from 'node:test';
import assert from 'node:assert/strict';
import {openCloudCart,setCloudCartItem} from '../src/cloud-cart-sync.js';

test('雲端購物車讀取前保留本機草稿，重讀不覆寫備份，失敗不更動草稿',async()=>{
  const map=new Map(),storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};
  const old=[{courseId:'a',kind:'recorded'}],remote=[{courseId:'b',kind:'coaching'}];
  const first=await openCloudCart({request:async()=>({items:remote}),storage,storageKey:'user',localDrafts:old});
  assert.deepEqual(first.backup,old);assert.deepEqual(first.items,remote);
  const second=await openCloudCart({request:async()=>({items:[]}),storage,storageKey:'user',localDrafts:remote});
  assert.deepEqual(second.backup,old);assert.deepEqual(JSON.parse(map.get(second.backupKey)),old);
  await assert.rejects(openCloudCart({request:async()=>{throw Error('離線')},storage,storageKey:'new',localDrafts:old}));
  assert.equal(map.has('new:cart-before-cloud-v1'),false);
  await assert.rejects(openCloudCart({request:async()=>({items:[]}),storage:{getItem:()=>null,setItem(){throw Error('空間不足')}},storageKey:'new',localDrafts:old}));
  const calls=[];assert.deepEqual(await setCloudCartItem(async(path,opts)=>{calls.push([path,opts]);return {items:remote}},'b','coaching',true),remote);
  assert.deepEqual(calls[0][1].data,{courseId:'b',kind:'coaching',selected:true});
});
