import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTusUpload} from '../server/stream-tus.mjs';

test('大影片上傳只向 Cloudflare 請求私人續傳網址，不將憑證傳給瀏覽器',async()=>{
  const config={accountId:'0123456789abcdef0123456789abcdef',apiToken:'synthetic-secret',fileSize:900000000,maxDurationSeconds:3600,creator:'admin'};
  let called=0;
  const fake=async(url,options)=>{called++;assert.match(url,/^https:\/\/api\.cloudflare\.com\//);assert.equal(options.headers['Upload-Length'],'900000000');assert.match(options.headers['Upload-Metadata'],/requiresignedurls/);assert.equal(options.headers.Authorization,'Bearer synthetic-secret');return new Response(null,{status:201,headers:{Location:'https://upload.videodelivery.net/synthetic','stream-media-id':'abcdef0123456789abcdef0123456789'}})};
  const result=await prepareTusUpload(config,fake);assert.equal(called,1);assert.equal(result.videoId,'abcdef0123456789abcdef0123456789');assert.doesNotMatch(JSON.stringify(result),/synthetic-secret/);
  await assert.rejects(prepareTusUpload({...config,fileSize:30000000001},fake));assert.equal(called,1);
  await assert.rejects(prepareTusUpload(config,async()=>new Response(null,{status:201,headers:{Location:'https://evil.example/upload','stream-media-id':'abcdef0123456789abcdef0123456789'}})));
});
