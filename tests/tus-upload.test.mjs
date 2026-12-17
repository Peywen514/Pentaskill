import test from 'node:test';
import assert from 'node:assert/strict';
import {createResumableUpload} from '../src/tus-upload.js';
import {Upload} from 'tus-js-client';

test('大影片使用分段與自動重試，上傳連結不傳到其他網域',async()=>{
  let options,started=0,aborted;
  class FakeUpload {constructor(file,settings){options=settings}start(){started++}async abort(terminate){aborted=terminate}}
  let progress,success=false;
  const upload=createResumableUpload({file:{size:900000000},uploadURL:'https://upload.videodelivery.net/test',UploadClass:FakeUpload,onProgress:(sent,total)=>progress=[sent,total],onSuccess:()=>success=true});
  assert.equal(options.chunkSize,10*1024*1024);assert.equal(options.storeFingerprintForResuming,false);assert.ok(options.retryDelays.length>1);
  upload.start();options.onProgress(10,100);options.onSuccess();await upload.pause();assert.equal(started,1);assert.equal(aborted,false);assert.deepEqual(progress,[10,100]);assert.equal(success,true);
  assert.throws(()=>createResumableUpload({file:{size:10},uploadURL:'https://evil.example/upload',UploadClass:FakeUpload}));
});

test('真實 tus 客戶端從伺服器回報的位置續傳，不重送已上傳的資料',async()=>{
  const size=15*1024*1024,initial=5*1024*1024,requests=[];
  let offset=initial;
  const httpStack={createRequest(method){const headers={};return {setHeader(name,value){headers[name]=value},setProgressHandler(){},async send(body){requests.push({method,offset:headers['Upload-Offset'],size:body?.size??0});if(method==='PATCH')offset+=body.size;return {getStatus:()=>method==='HEAD'?200:204,getHeader:name=>name==='Upload-Offset'?String(offset):name==='Upload-Length'?String(size):null}}}}};
  const fileReader={async openFile(){return {size,async slice(start,end){return {value:{size:end-start},done:end>=size}},close(){}}}};
  class TestUpload extends Upload {constructor(file,options){super(file,{...options,httpStack,fileReader})}}
  await new Promise((resolve,reject)=>{const client=createResumableUpload({file:{size},uploadURL:'https://upload.videodelivery.net/test',UploadClass:TestUpload,onSuccess:resolve,onError:reject});client.start()});
  assert.deepEqual(requests,[{method:'HEAD',offset:undefined,size:0},{method:'PATCH',offset:String(initial),size:size-initial}]);
});

test('超過 200 MB 的合成影片分段上傳，中斷後從伺服器確認的位置續傳',async()=>{
  const size=215*1024*1024,chunk=10*1024*1024,requests=[];
  let offset=0,interrupted=false;
  const httpStack={createRequest(method){const headers={};return {
    setHeader(name,value){headers[name]=value},getHeader(name){return headers[name]},getMethod(){return method},getURL(){return 'https://upload.videodelivery.net/synthetic'},setProgressHandler(){},abort(){},
    async send(body){
      const start=Number(headers['Upload-Offset']);
      requests.push({method,start,size:body?.size??0});
      if(method==='PATCH'&&!interrupted&&start===chunk*2){interrupted=true;throw new Error('synthetic network failure')}
      if(method==='PATCH'){assert.equal(start,offset);offset+=body.size}
      return {getStatus:()=>method==='HEAD'?200:204,getHeader:name=>name==='Upload-Offset'?String(offset):name==='Upload-Length'?String(size):null};
    }
  }}};
  const fileReader={async openFile(){return {size,async slice(start,end){return {value:{size:end-start},done:end>=size}},close(){}}}};
  class TestUpload extends Upload {constructor(file,options){super(file,{...options,httpStack,fileReader,retryDelays:[]})}}
  const makeUpload=(onSuccess,onError)=>createResumableUpload({file:{size},uploadURL:'https://upload.videodelivery.net/synthetic',UploadClass:TestUpload,onSuccess,onError});
  await new Promise(resolve=>makeUpload(()=>assert.fail('應先中斷'),message=>{assert.match(message,/中斷/);resolve()}).start());
  assert.equal(offset,chunk*2);
  await new Promise((resolve,reject)=>makeUpload(resolve,reject).start());
  assert.equal(offset,size);
  const secondHead=requests.findIndex((r,i)=>i>0&&r.method==='HEAD');
  assert.ok(secondHead>0);
  assert.equal(requests[secondHead+1].start,chunk*2);
  assert.ok(requests.filter(r=>r.method==='PATCH').every(r=>r.size<=chunk));
});
