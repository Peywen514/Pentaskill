// Creates two synthetic accounts in the explicitly isolated preview D1. No cleanup.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const base='https://pentaskill-cloud-preview-20261217.pey514514.workers.dev';
const request=(path,options={})=>fetch(base+path,{redirect:'manual',...options});
async function register(){
  const email=`permission-${randomUUID()}@example.test`;
  const response=await request('/api/auth/register',{method:'POST',headers:{Origin:base,'Content-Type':'application/json','X-PentaSkill-Client':'web'},body:JSON.stringify({email,password:'synthetic-test-123',name:'合成權限測試'})});
  assert.equal(response.status,201);
  const cookie=response.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
  return cookie;
}
const salary=cookie=>request('/api/finance/my-salary?month=2026-12',{headers:cookie?{Cookie:cookie}:{}});
const quote=cookie=>request('/api/coaching-quote?id=unknown',{headers:cookie?{Cookie:cookie}:{}});
assert.equal((await salary()).status,401);
assert.equal((await quote()).status,401);
for(const cookie of [await register(),await register()]){
  const response=await salary(cookie);assert.equal(response.status,200);
  const report=await response.json();assert.equal(report.eligible,false);assert.deepEqual(report.records,[]);
  assert.equal((await quote(cookie)).status,404);
}
console.log('Isolated preview: anonymous requests rejected; two new synthetic users have no salary records and cannot read an unknown quote. Two accounts retained.');
