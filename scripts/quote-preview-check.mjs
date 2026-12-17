// Smoke test against the local shared preview with synthetic accounts only.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const site='http://127.0.0.1:'+(process.argv[2]??4193),admin='http://127.0.0.1:'+(process.argv[3]??4194),suffix=randomUUID();
async function register(name){const response=await fetch(site+'/api/auth/register',{method:'POST',headers:{Origin:site,'Content-Type':'application/json','X-PentaSkill-Client':'web'},body:JSON.stringify({name,email:name+suffix+'@example.test',password:'synthetic-test-123'})});assert.equal(response.status,201);return {user:(await response.json()).user,cookie:response.headers.get('set-cookie').split(';')[0]}}
const one=await register('test-one'),two=await register('test-two');
const login=await fetch(site+'/api/auth/login',{method:'POST',headers:{Origin:site,'Content-Type':'application/json','X-PentaSkill-Client':'web'},body:JSON.stringify({email:one.user.email,password:'synthetic-test-123'})});assert.equal(login.status,200);
const members=await (await fetch(admin+'/api/members?search='+encodeURIComponent(one.user.email))).json();assert.equal(members.members[0].id,one.user.id);
const post=body=>({method:'POST',headers:{Origin:admin,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)});
const created=await fetch(admin+'/api/coaching-quote/create',post({userId:one.user.id,courseId:null,description:'合成個教測試',amount:100,credits:2,expiresAt:Date.now()+86400000}));assert.equal(created.status,200);const quote=await created.json();assert.equal(quote.siteOrigin,site);
const list=await (await fetch(admin+'/api/coaching-quote/list')).json();assert.equal(list.quotes.find(item=>item.id===quote.id)?.status,'active');
const get=cookie=>fetch(site+'/api/coaching-quote?id='+quote.id,{headers:{Cookie:cookie}});
assert.equal((await get(one.cookie)).status,200);assert.equal((await get(two.cookie)).status,404);assert.equal((await get('')).status,401);
assert.equal((await fetch(admin+'/api/coaching-quote/revoke',post({id:quote.id}))).status,200);assert.equal((await get(one.cookie)).status,404);assert.equal((await (await fetch(admin+'/api/coaching-quote/list')).json()).quotes.find(item=>item.id===quote.id)?.status,'revoked');
console.log('Shared preview: registration, member search, quote creation, ownership and revocation passed.');
