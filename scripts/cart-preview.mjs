// Local-only front-end preview. All API responses are synthetic; no external form or payment.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve, sep, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {initialCourses} from '../src/catalog.js';

const port=Number(process.argv[2]??4190), origin=`http://127.0.0.1:${port}`;
if(!Number.isInteger(port)||port<1024||port>65535||port===4175)throw Error('Invalid preview port');
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const user={id:'cart-preview-student',name:'測試學員',email:'preview@example.test',role:'student'};
const responses={'/api/auth/session':{user},'/api/catalog':{courses:initialCourses,categories:[]},'/api/learning':{completed:[],answers:null},'/api/favorites':{favorites:[]},'/api/payments/status':{stageAvailable:true},'/api/workspace':{user},'/api/my-courses':{courses:[]},'/api/payments/orders':{orders:[]},'/api/coaching-quote':{courseId:'ai-starter',courseTitle:'AI 輕鬆起步',description:'完整錄播課程，搭配一對一個教陪跑。\n依你的工作情境與學習目標，協助釐清問題、練習應用，並一起規劃下一步。',amount:12800,credits:4,expiresAt:Date.now()+14*86400000}};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
createServer(async(req,res)=>{
  if(req.headers.host!==`127.0.0.1:${port}`){res.writeHead(403).end();return}
  const url=new URL(req.url,origin);
  if(url.pathname.startsWith('/api/')){
    const data=req.method==='GET'&&responses[url.pathname];
    res.writeHead(data?200:409,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(data||{error:'這是本機前端預覽，不會送出表單或建立付款訂單。'}));return;
  }
  if(req.method!=='GET'){res.writeHead(405).end();return}
  let pathname;try{pathname=decodeURIComponent(url.pathname)}catch{res.writeHead(400).end();return}
  if(pathname==='/')pathname='/index.html';
  if(!(pathname==='/index.html'||pathname.startsWith('/src/')||pathname.startsWith('/assets/'))||pathname.includes('\\')||pathname.split('/').some(part=>part.startsWith('.'))){res.writeHead(404).end();return}
  const target=resolve(root,'.'+pathname);if(!target.startsWith(root+sep)){res.writeHead(404).end();return}
  try{let data=await readFile(target);if(pathname==='/index.html')data=Buffer.from(data.toString('utf8').replace('<body>','<body><div style="background:#fff4d8;color:#29213d;padding:10px;text-align:center;font:14px system-ui">本機前端預覽：課程與帳號為示範資料，不會送出諮詢或付款。</div>'));res.writeHead(200,{'Content-Type':types[extname(pathname).toLowerCase()]??'application/octet-stream','Cache-Control':'no-store'}).end(data)}catch{res.writeHead(404).end()}
}).listen(port,'127.0.0.1',()=>console.log(`Cart preview: ${origin}/`));
