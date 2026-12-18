// Synthetic accounts in a separate local-only preview; data is intentionally retained until it exits.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const port=Number(process.argv[2]??46275);
if(!Number.isInteger(port)||port===4175||port<1024||port>65535)throw Error('Invalid port');
const base=`http://127.0.0.1:${port}`,email=`cart-${randomUUID()}@example.test`,password='synthetic-only-123';
const post=(path,data,cookie)=>fetch(base+path,{method:'POST',headers:{Origin:base,'Content-Type':'application/json','X-PentaSkill-Client':'web',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
const register=await post('/api/auth/register',{email,password,name:'合成購物車測試'});assert.equal(register.status,201);
const first=register.headers.get('set-cookie').split(';')[0];
const login=await post('/api/auth/login',{email,password});assert.equal(login.status,200);
const second=login.headers.get('set-cookie').split(';')[0];
const add=await post('/api/cart',{courseId:'ai-starter',kind:'recorded',selected:true},first);assert.equal(add.status,200);
const get=()=>fetch(base+'/api/cart',{headers:{Cookie:second}});
assert.equal((await (await get()).json()).items.length,1);
assert.equal((await post('/api/cart',{courseId:'ai-starter',kind:'recorded',selected:false},second)).status,200);
assert.equal((await (await get()).json()).items.length,0);
console.log('本機隔離預覽：兩個登入工作階段的購物車新增、讀取與移除通過；合成帳號保留。');
