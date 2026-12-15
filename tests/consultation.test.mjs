import test from 'node:test';
import assert from 'node:assert/strict';
import {submitConsultation} from '../server/consultation.mjs';

test('諮詢資料符合舊表單格式，只有 Apps Script 明確回覆成功才確認送出',async()=>{
  const env={CONSULTATION_ENABLED:'true',CONSULTATION_SCRIPT_URL:'https://script.google.com/macros/s/test_deployment/exec'};
  const input={name:'測試學員',phone:'0912345678',email:'test@example.test',course:'課程 A',goal:'學習',notes:'=1+1'};
  let received;
  const fake=async(url,options)=>{received=JSON.parse(options.body);assert.equal(url,env.CONSULTATION_SCRIPT_URL);return new Response(JSON.stringify({status:'success'}),{status:200})};
  assert.deepEqual(await submitConsultation(input,env,fake),{ok:true});assert.equal(received.type,'lead');assert.equal(received.notes,"'=1+1");assert.equal(received.course,'課程 A');
  await assert.rejects(submitConsultation(input,{},fake),error=>error.status===503);
  await assert.rejects(submitConsultation({...input,email:'bad'},env,fake),error=>error.status===400);
  await assert.rejects(submitConsultation(input,{...env,CONSULTATION_SCRIPT_URL:'https://evil.example/exec'},fake),error=>error.status===503);
  await assert.rejects(submitConsultation(input,env,async()=>new Response(JSON.stringify({status:'error'}),{status:200})),error=>error.status===502);
});
