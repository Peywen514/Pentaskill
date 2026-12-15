// Local copy of the existing website, with fake APIs and no checkout.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {initialCourses} from '../src/catalog.js';
import {submitConsultation} from '../server/consultation.mjs';
const root=resolve(new URL('..',import.meta.url).pathname.replace(/^\/(?:([A-Za-z]):)/,'$1:'));
const user={id:'preview-student',name:'測試學員',email:'preview@example.test',role:'student'};
const responses={'/api/auth/session':{user},'/api/catalog':{courses:initialCourses,categories:[]},'/api/learning':{completed:[],answers:null},'/api/favorites':{favorites:[]},'/api/payments/status':{stageAvailable:true},'/api/workspace':{user},'/api/my-courses':{courses:[]},'/api/payments/orders':{orders:[]}};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:4180'){res.writeHead(403).end();return}
  const url=new URL(req.url,'http://127.0.0.1:4180');
  if(url.pathname==='/api/consultation'&&req.method==='POST'){
    if(req.headers.origin!=='http://127.0.0.1:4180'||req.headers['x-pentaskill-client']!=='web'){res.writeHead(403).end();return}
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192){res.writeHead(413).end();return}}
    try{const result=await submitConsultation(JSON.parse(raw),{CONSULTATION_ENABLED:'true',CONSULTATION_SCRIPT_URL:process.env.CONSULTATION_SCRIPT_URL});res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(result))}catch(error){res.writeHead(error.status??400,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify({error:error.status?error.message:'資料格式不正確'}))}return;
  }
  if(url.pathname.startsWith('/api/')){
    const data=responses[url.pathname];res.writeHead(data?200:409,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(data??{error:'這是本機畫面預覽，不會建立訂單或付款。'}));return;
  }
  if(req.method!=='GET'){res.writeHead(405).end();return}
  let pathname;try{pathname=decodeURIComponent(url.pathname)}catch{res.writeHead(400).end();return}
  if(pathname==='/')pathname='/index.html';
  if(!(pathname==='/index.html'||pathname.startsWith('/src/')||pathname.startsWith('/assets/'))||pathname.includes('\\')||pathname.split('/').some(part=>part.startsWith('.'))){res.writeHead(404).end();return}
  const target=resolve(root,'.'+pathname);if(!target.startsWith(root+sep)){res.writeHead(404).end();return}
  try{let data=await readFile(target);if(pathname==='/index.html')data=Buffer.from(data.toString('utf8').replace('<body>','<body><div style="background:#fff4d8;color:#29213d;padding:10px;text-align:center;font:14px system-ui">本機畫面預覽：不會付款；諮詢表單送出後會傳送至既有 Google 試算表，並可能寄送通知。</div>'));const ext=pathname.slice(pathname.lastIndexOf('.')).toLowerCase();res.writeHead(200,{'Content-Type':types[ext]??'application/octet-stream','Cache-Control':'no-store'}).end(data)}catch{res.writeHead(404).end()}
}).listen(4180,'127.0.0.1',()=>console.log('Existing website purchase preview: http://127.0.0.1:4180/#course/ai-starter'));
