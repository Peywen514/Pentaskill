// Local-only, synthetic data and simulated identity. Never use this as authentication.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { isolatedAdmin } from '../server/admin-isolated.mjs';

const sqlite = new DatabaseSync(':memory:');
for (const name of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql']) sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
const insert = sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)');
insert.run('preview-admin','admin@example.test','測試管理員','not-a-password','admin',1,Date.now());
insert.run('preview-student','student@example.test','測試學員','not-a-password','student',1,Date.now());
insert.run('preview-instructor','teacher@example.test','測試講師','not-a-password','instructor',1,Date.now());
const db = {prepare(sql){return {values:[],bind(...v){this.values=v;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}}}},async batch(statements){return Promise.all(statements.map(s=>s.all()))}};
const env = {DB:db,ADMIN_EMAIL:'admin@example.test',ADMIN_ACCESS_AUD:'local-preview'};
const ctx = {access:{aud:'local-preview',getIdentity:async()=>({email:'admin@example.test'})}};
const port=4175;
createServer(async (req,res)=>{
  if (req.headers.host !== `127.0.0.1:${port}` || req.method !== 'GET') {res.writeHead(403);res.end('Forbidden');return}
  try {
    const response=await isolatedAdmin(new Request(`http://127.0.0.1:${port}${req.url}`,{method:'GET'}),env,ctx);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end('Preview error')}
}).listen(port,'127.0.0.1',()=>console.log(`Local test only: http://127.0.0.1:${port}/`));
