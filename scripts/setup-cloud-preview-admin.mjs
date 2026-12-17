// Sets up only the explicitly named preview Worker and D1. Never prints identities or secrets.
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {writeFile,unlink,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
const database='pentaskill-cloud-preview-20261217',id='56efc3d0-eabc-4565-ad1d-338af3b347cd';
const config='wrangler.cloud-preview-admin-gate.jsonc',host='pentaskill-cloud-preview-admin-20261217.pey514514.workers.dev';
function cli(args,input){const result=spawnSync(process.execPath,[wrangler,...args],{encoding:'utf8',input,windowsHide:true,maxBuffer:5*1024*1024});if(result.status!==0)throw Error('Cloudflare command failed: '+args.slice(0,3).join(' '));return result.stdout}
const info=JSON.parse(cli(['d1','info',database,'--json']));if(info.uuid!==id||info.name!==database)throw Error('Preview D1 identity mismatch');
const old=JSON.parse(cli(['versions','view','1e5036b8-2999-439d-9645-cfad53d6304d','--config','wrangler.admin-isolated-test.jsonc','--json']));
const email=old.resources.bindings.find(item=>item.name==='ADMIN_EMAIL'&&item.type==='plain_text')?.text?.trim().toLowerCase();
if(typeof email!=='string'||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Existing isolated administrator not confirmed');
const response=await fetch('https://'+host+'/',{redirect:'manual'}),location=response.headers.get('location');
if(response.status!==302||!location)throw Error('Access redirect not confirmed');
const url=new URL(location);if(!url.hostname.endsWith('.cloudflareaccess.com'))throw Error('Unexpected Access redirect');
const meta=JSON.parse(Buffer.from(url.searchParams.get('meta').split('.')[1],'base64url').toString());
if(meta.hostname!==host||typeof meta.aud!=='string'||!/^[a-f0-9]{64}$/i.test(meta.aud)||meta.exp*1000<Date.now())throw Error('Access audience could not be confirmed');
const escaped=email.replaceAll("'","''");await mkdir('.data',{recursive:true});const path='.data/preview-admin-'+randomUUID()+'.sql';
try{
  await writeFile(path,`INSERT INTO users(id,email,name,password_hash,role,active,created_at) SELECT 'preview-access-admin','${escaped}','測試管理員','!','admin',1,unixepoch()*1000 WHERE NOT EXISTS (SELECT 1 FROM users WHERE email='${escaped}');\n`,{encoding:'utf8',flag:'wx'});
  cli(['d1','execute',database,'--remote','--config',config,'--file',path,'--json']);
  const output=cli(['d1','execute',database,'--remote','--config',config,'--command',`SELECT count(*) AS matched FROM users WHERE id='preview-access-admin' AND email='${escaped}' AND role='admin' AND active=1`,'--json']);
  const start=output.search(/\[\s*\{\s*"results"/);if(start<0)throw Error('Unexpected D1 response');
  const result=JSON.parse(output.slice(start));
  if(result[0]?.results?.[0]?.matched!==1)throw Error('Administrator identity conflicts with existing preview account; no role was changed');
  cli(['secret','put','ADMIN_EMAIL','--config',config],email+'\n');
  cli(['secret','put','ADMIN_ACCESS_AUD','--config',config],meta.aud+'\n');
  console.log('Preview administrator and Access bindings configured; no values displayed.');
}finally{await unlink(path).catch(()=>{})}
