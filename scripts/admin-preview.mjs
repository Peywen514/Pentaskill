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
const db = {prepare(sql){return {values:[],bind(...v){this.values=v;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},execute(){return {results:sqlite.prepare(sql).all(...this.values)}},async all(){return this.execute()}}},async batch(statements){sqlite.exec('BEGIN');try{const results=statements.map(statement=>statement.execute());sqlite.exec('COMMIT');return results}catch(error){sqlite.exec('ROLLBACK');throw error}}};
const previewRole=process.env.PENTASKILL_PREVIEW_ROLE??'admin';
if(!['admin','instructor'].includes(previewRole))throw Error('PENTASKILL_PREVIEW_ROLE must be admin or instructor');
const env = {DB:db,ADMIN_EMAIL:'admin@example.test',ADMIN_ACCESS_AUD:'local-preview',ADMIN_ORIGIN:'http://127.0.0.1:4175',INSTRUCTOR_ENABLED:'true',INSTRUCTOR_REVISION_KEY:'local-preview-only-0123456789abcdef'};
const ctx = {access:{aud:'local-preview',getIdentity:async()=>({email:previewRole==='admin'?'admin@example.test':'teacher@example.test'})}};
const port=4175;
createServer(async (req,res)=>{
  if (req.headers.host !== `127.0.0.1:${port}` || !['GET','POST'].includes(req.method)) {res.writeHead(403);res.end('Forbidden');return}
  try {
    const chunks=[];let size=0;
    for await (const chunk of req) {size+=chunk.length;if(size>32768){res.writeHead(413);res.end('Too large');return}chunks.push(chunk)}
    const options={method:req.method,headers:req.headers};
    if(req.method==='POST') options.body=Buffer.concat(chunks);
    const response=await isolatedAdmin(new Request(`http://127.0.0.1:${port}${req.url}`,options),env,ctx);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end('Preview error')}
}).listen(port,'127.0.0.1',()=>console.log(`Local test only (${previewRole}): http://127.0.0.1:${port}/`));
