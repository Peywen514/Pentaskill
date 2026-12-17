// Only synthetic requests to the explicitly named isolated preview.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const base='https://pentaskill-cloud-preview-20261217.pey514514.workers.dev';
const root=await fetch(base+'/');assert.equal(root.status,200);assert.match(await root.text(),/雲端隔離測試/);
const catalog=await fetch(base+'/api/catalog');assert.equal(catalog.status,200);assert.equal((await catalog.json()).courses.length,4);
assert.equal((await fetch(base+'/api/admin/members')).status,404);
assert.equal((await (await fetch(base+'/api/payments/status')).json()).stageAvailable,false);
assert.equal((await fetch(base+'/api/coaching-quote?id=unknown')).status,401);
const email='preview-'+randomUUID()+'@example.test',password='synthetic-only-123';
const post=(path,data,cookie='')=>fetch(base+path,{method:'POST',headers:{Origin:base,'Content-Type':'application/json','X-PentaSkill-Client':'web',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
const registration=await post('/api/auth/register',{email,password,name:'合成測試學員'});assert.equal(registration.status,201);
const cookie=registration.headers.get('set-cookie').split(';')[0];assert.ok((await (await fetch(base+'/api/auth/session',{headers:{Cookie:cookie}})).json()).user);
assert.equal((await post('/api/auth/logout',{},cookie)).status,200);
const login=await post('/api/auth/login',{email,password});assert.equal(login.status,200);
console.log('Isolated cloud preview: banner, catalog, disabled admin/payment, registration, session and login passed. One synthetic test account remains in the isolated D1.');
