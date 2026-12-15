// Local synthetic accounts only. Exercises the actual authenticated order API.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {D1AuthStore} from '../server/d1-store.mjs';
import {workerApi} from '../server/worker.mjs';

const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
for(const name of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0004_ecpay_orders.sql','0005_course_favorites.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
const db={prepare(sql){return {values:[],bind(...v){this.values=v;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}},async run(){sqlite.prepare(sql).run(...this.values);return {success:true}}}},async batch(statements){sqlite.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());sqlite.exec('COMMIT');return result}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const store=new D1AuthStore(db),now=Date.now();
for(const [id,name] of [['preview-a','測試學員 A'],['preview-b','測試學員 B']])sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)').run(id,id+'@example.test',name,'not-a-password','student',1,now);
const courses=sqlite.prepare('SELECT id,data FROM courses LIMIT 4').all();
const add=sqlite.prepare('INSERT INTO payment_orders(merchant_trade_no,user_id,course_id,course_title,amount,status,created_at,paid_at,ecpay_trade_no) VALUES (?,?,?,?,?,?,?,?,?)');
for(const [i,user,status] of [[0,'preview-a','pending'],[1,'preview-a','paid'],[2,'preview-a','paid'],[3,'preview-b','pending']])add.run('PREVIEW'+i,user,courses[i].id,'範例課程 '+(i+1),1000,status,now+i,status==='paid'?now:null,status==='paid'?'TRADE'+i:null);
sqlite.prepare('INSERT INTO payment_entitlements(user_id,course_id,merchant_trade_no,granted_at) VALUES (?,?,?,?)').run('preview-a',courses[1].id,'PREVIEW1',now);
const env={ECPAY_MODE:'stage'},origin='http://127.0.0.1:4177';
const html=`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>測試帳號付款紀錄</title><style>body{font:16px system-ui,sans-serif;background:#f6f4fa;color:#28233b;margin:0}header{background:#28213e;color:white;padding:24px}main{max-width:760px;margin:32px auto;padding:0 18px}.notice,.panel{background:white;border:1px solid #e1dce9;border-radius:12px;padding:22px;margin-bottom:18px}.notice{background:#fff5df}button{font:inherit;padding:10px;margin:4px;cursor:pointer}.order{border-top:1px solid #eee;padding:16px 0;display:grid;gap:6px}span{color:#655c78}</style><header><h1>精五門｜測試付款紀錄</h1></header><main><div class="notice">獨立的本機測試資料；沒有連接綠界或正式會員。切換帳號可檢查兩人看到的紀錄。</div><section class="panel"><button data-user="a">切換測試學員 A</button><button data-user="b">切換測試學員 B</button><p id="identity">請選擇測試帳號。</p></section><section class="panel"><h2>測試付款紀錄</h2><button id="refresh" disabled>重新確認狀態</button><p id="status" role="status">尚未選擇帳號。</p><div id="orders"></div></section></main><script>let selected='';async function load(){if(!selected)return;const res=await fetch('/api/payments/orders');const data=await res.json();const root=document.querySelector('#orders');root.replaceChildren();document.querySelector('#status').textContent=data.orders.length?'':'目前沒有測試付款紀錄。';for(const o of data.orders){const row=document.createElement('div'),title=document.createElement('strong'),state=document.createElement('span');row.className='order';title.textContent=o.title;state.textContent=o.status==='paid'?(o.active?'付款成功，課程已開通':'付款成功，請聯絡客服確認課程權限'):'付款狀態確認中；若尚未付款，請先完成付款。';row.append(title,state);root.append(row)}}document.querySelector('#refresh').onclick=load;for(const button of document.querySelectorAll('[data-user]'))button.onclick=async()=>{const r=await fetch('/switch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:button.dataset.user})});if(!r.ok){document.querySelector('#status').textContent='切換失敗';return}document.querySelector('#identity').textContent='目前：測試學員 '+button.dataset.user.toUpperCase();selected=button.dataset.user;document.querySelector('#refresh').disabled=false;await load()};</script></html>`;
createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:4177'){res.writeHead(403).end();return}
  if(req.url==='/'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html);return}
  if(req.url==='/switch'&&req.method==='POST'){
    if(req.headers.origin!==origin){res.writeHead(403).end();return}let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>100){res.writeHead(413).end();return}}
    let input;try{input=JSON.parse(raw)}catch{res.writeHead(400).end();return}if(!['a','b'].includes(input.user)){res.writeHead(400).end();return}
    const token=await store.createSession('preview-'+input.user);res.writeHead(204,{'Set-Cookie':`pentaskill_payment_preview=${token}; HttpOnly; SameSite=Strict; Path=/`,'Cache-Control':'no-store'}).end();return;
  }
  if(req.url==='/api/payments/orders'&&req.method==='GET'){
    const match=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('pentaskill_payment_preview='));
    const cookie=match.length===1?'pentaskill_session='+match[0].slice('pentaskill_payment_preview='.length):'';
    const response=await workerApi(new Request(origin+req.url,{headers:{Cookie:cookie}}),store,env);res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));return;
  }
  res.writeHead(404).end();
}).listen(4177,'127.0.0.1',()=>console.log('Local account isolation preview: '+origin));
