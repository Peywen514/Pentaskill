// Uses only the synthetic accounts in a separate in-memory coaching preview.
import assert from 'node:assert/strict';
const sitePort=Number(process.argv[2]??46283),adminPort=Number(process.argv[3]??46284);
if(![sitePort,adminPort].every(p=>Number.isInteger(p)&&p>=1024&&p<=65535&&p!==4175)||sitePort===adminPort)throw Error('Invalid preview ports');
const site=`http://127.0.0.1:${sitePort}`,admin=`http://127.0.0.1:${adminPort}`;
const post=(path,data,cookie='')=>fetch(site+path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json','X-PentaSkill-Client':'web',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
async function login(email){const r=await post('/api/auth/login',{email,password:'synthetic-only-123'});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]}
const student=await login('student@example.test'),teacher=await login('teacher@example.test');
const get=(path,cookie)=>fetch(site+path,{headers:{Cookie:cookie}}).then(async r=>{assert.equal(r.status,200);return r.json()});
const slot=(await get('/api/coaching/slots',student)).slots[0];assert.ok(slot);
const reserved=await post('/api/coaching/reserve',{instructorId:slot.instructorId,startsAt:slot.startsAt,topic:'合成同步測試'},student);assert.equal(reserved.status,200);const booking=await reserved.json();
assert.ok((await get('/api/coaching/bookings',student)).bookings.some(b=>b.id===booking.id));
assert.ok((await get('/api/instructor/coaching/bookings',teacher)).bookings.some(b=>b.id===booking.id));
assert.equal((await get('/api/instructor/coaching/notifications',teacher)).notifications.filter(n=>n.event==='reserved').length,1);
let response=await fetch(admin+'/api/coaching/bookings');assert.equal(response.status,200);assert.ok((await response.json()).bookings.some(b=>b.id===booking.id));
response=await fetch(admin+'/api/coaching/notifications');assert.equal(response.status,200);assert.equal((await response.json()).notifications.filter(n=>n.event==='reserved').length,1);
assert.equal((await post('/api/coaching/cancel',{id:booking.id},student)).status,200);
assert.equal((await get('/api/instructor/coaching/notifications',teacher)).notifications.filter(n=>n.event==='cancelled').length,1);
console.log('本機隔離預覽：學員、指定講師、管理員同步預約與取消通知通過；合成紀錄保留。');
