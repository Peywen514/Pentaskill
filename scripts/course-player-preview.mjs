// Synthetic local-only preview; no accounts, databases, or real video credentials.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const port=4191;
const html='<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>上課頁本機測試</title><link rel="stylesheet" href="/styles.css"></head><body><main id="main"></main><script type="module" src="/preview.js"></script></body></html>';
const preview=`import {mountCoursePlayer} from '/course-player.js';const request=async(path)=>path.endsWith('/outline')?{title:'合成測試課程',playerHost:'customer-synthetic.cloudflarestream.com',units:[{id:'u1',title:'認識工具',chapters:[{id:'c1',title:'開始之前'},{id:'c2',title:'認識工具'}]},{id:'u2',title:'動手實作',chapters:[{id:'c3',title:'第一個練習'}]}]}:{token:'synthetic-test-token'};mountCoursePlayer(document.querySelector('#main'),'synthetic',request);`;
createServer(async(req,res)=>{
  if(req.headers.host!==`127.0.0.1:${port}`){res.writeHead(403).end();return}
  const paths={'/course-player.js':['../src/course-player.js','text/javascript; charset=utf-8'],'/styles.css':['../src/styles.css','text/css; charset=utf-8']};
  if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);return}
  if(req.url==='/preview.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(preview);return}
  if(paths[req.url]){const [path,type]=paths[req.url];res.writeHead(200,{'Content-Type':type}).end(await readFile(new URL(path,import.meta.url)));return}
  res.writeHead(404).end();
}).listen(port,'127.0.0.1',()=>console.log(`Synthetic course player preview: http://127.0.0.1:${port}/`));
