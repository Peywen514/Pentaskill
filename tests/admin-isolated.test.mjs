import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { isolatedAdmin } from '../server/admin-isolated.mjs';
import { workerApi } from '../server/worker.mjs';
import { verifyPassword } from '../server/auth-core.mjs';

function fixture(){
  const sqlite=new DatabaseSync(':memory:');
  for(const name of ['0001_members.sql','0002_learning.sql','0003_initial_catalog.sql','0006_course_videos.sql']) sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const db={prepare(sql){return {values:[],bind(...v){this.values=v;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}}}},async batch(ss){return Promise.all(ss.map(s=>s.all()))}};
  sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)').run('owner','owner@example.test','測試','fake','admin',1,1);
  return {sqlite,env:{DB:db,ADMIN_EMAIL:'owner@example.test',ADMIN_ACCESS_AUD:'aud',ADMIN_ORIGIN:'https://admin.example.test'}};
}
const ctx=(email='owner@example.test',aud='aud')=>({access:{aud,getIdentity:async()=>({email})}});
const req=(path='/api/members',options={})=>new Request('https://admin.example.test'+path,options);

test('管理員只能將私人影片綁定現有章節，重複綁定不覆蓋',async()=>{
  const {sqlite,env}=fixture();try{
    const course=JSON.parse(sqlite.prepare("SELECT data FROM courses WHERE id='ai-starter'").get().data);
    course.courseUnits=[{id:'unit-1',title:'單元',chapters:[{id:'chapter-1',title:'章節'}]}];
    sqlite.prepare("UPDATE courses SET data=? WHERE id='ai-starter'").run(JSON.stringify(course));
    const catalog=await (await isolatedAdmin(req('/api/catalog'),env,ctx())).json(),current=catalog.courses.find(c=>c.id==='ai-starter');
    let privateVideo=false;const enabled={...env,COURSE_VIDEO_ADMIN_ENABLED:'true',STREAM:{video:()=>({details:async()=>({requireSignedURLs:privateVideo})})}};
    const body={courseId:current.id,chapterId:'chapter-1',videoId:'0123456789abcdef0123456789abcdef',revision:current.revision};
    const statusRequest=req('/api/course-video/status?courseId=ai-starter&chapterId=chapter-1');
    assert.equal((await isolatedAdmin(statusRequest,env,ctx())).status,503);
    assert.equal((await isolatedAdmin(statusRequest,enabled,ctx('other@example.test'))).status,403);
    assert.deepEqual(await (await isolatedAdmin(statusRequest,enabled,ctx())).json(),{state:'missing',durationSeconds:null});
    const post=value=>req('/api/course-video/bind',{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(value)});
    const uploadBody={courseId:current.id,chapterId:'chapter-1',revision:current.revision,fileSize:1024};
    const uploadReq=value=>req('/api/course-video/upload',{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(value)});
    let calls=0;const uploadEnv={...enabled,COURSE_VIDEO_MAX_DURATION_SECONDS:'3600',STREAM:{...enabled.STREAM,createDirectUpload:async options=>{calls++;assert.equal(options.requireSignedURLs,true);return {id:body.videoId,uploadURL:'https://upload.videodelivery.net/one-time-test'}}}};
    assert.equal((await isolatedAdmin(uploadReq(uploadBody),env,ctx())).status,503);
    assert.equal((await isolatedAdmin(uploadReq({...uploadBody,fileSize:200000001}),uploadEnv,ctx())).status,400);
    assert.equal((await isolatedAdmin(uploadReq({...uploadBody,revision:'stale'}),uploadEnv,ctx())).status,409);assert.equal(calls,0);
    const prepared=await isolatedAdmin(uploadReq(uploadBody),uploadEnv,ctx());assert.equal(prepared.status,200);assert.equal((await prepared.json()).videoId,body.videoId);assert.equal(calls,1);
    const originalFetch=globalThis.fetch;
    try {
      globalThis.fetch=async(url,options)=>{assert.match(url,/^https:\/\/api\.cloudflare\.com\//);assert.equal(options.headers['Upload-Length'],'900000000');assert.match(options.headers['Upload-Metadata'],/requiresignedurls/);return new Response(null,{status:201,headers:{Location:'https://upload.videodelivery.net/tus-test','stream-media-id':body.videoId}})};
      const tusEnv={...uploadEnv,CLOUDFLARE_STREAM_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',CLOUDFLARE_STREAM_API_TOKEN:'test-only-token'};
      const tus=await isolatedAdmin(uploadReq({...uploadBody,protocol:'tus',fileSize:900000000}),tusEnv,ctx());assert.equal(tus.status,200);
      const tusResult=await tus.json();assert.equal(tusResult.videoId,body.videoId);assert.doesNotMatch(JSON.stringify(tusResult),/test-only-token/);
    } finally {globalThis.fetch=originalFetch}
    const badUrl={...uploadEnv,STREAM:{createDirectUpload:async()=>({id:body.videoId,uploadURL:'https://example.test/upload'})}};
    assert.equal((await isolatedAdmin(uploadReq(uploadBody),badUrl,ctx())).status,503);
    const revokedUpload={...uploadEnv,STREAM:{createDirectUpload:async()=>{sqlite.prepare("UPDATE users SET active=0 WHERE id='owner'").run();return {id:body.videoId,uploadURL:'https://upload.videodelivery.net/test'}}}};
    assert.equal((await isolatedAdmin(uploadReq(uploadBody),revokedUpload,ctx())).status,403);
    sqlite.prepare("UPDATE users SET active=1 WHERE id='owner'").run();
    assert.equal((await isolatedAdmin(post(body),env,ctx())).status,503);
    assert.equal((await isolatedAdmin(post(body),enabled,ctx('other@example.test'))).status,403);
    assert.equal((await isolatedAdmin(post(body),enabled,ctx())).status,409);
    privateVideo=true;
    assert.equal((await isolatedAdmin(post({...body,chapterId:'missing'}),enabled,ctx())).status,404);
    assert.equal((await isolatedAdmin(post({...body,revision:'stale'}),enabled,ctx())).status,409);
    const demoted={...enabled,STREAM:{video:()=>({details:async()=>{sqlite.prepare("UPDATE users SET role='student' WHERE id='owner'").run();return {requireSignedURLs:true}}})}};
    assert.equal((await isolatedAdmin(post(body),demoted,ctx())).status,403);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM course_videos').get().n,0);
    sqlite.prepare("UPDATE users SET role='admin' WHERE id='owner'").run();
    assert.equal((await isolatedAdmin(post(body),enabled,ctx())).status,200);
    assert.equal((await isolatedAdmin(post(body),enabled,ctx())).status,200);
    const detailsEnv=details=>({...enabled,STREAM:{video:()=>({details:async()=>details})}});
    let videoStatus=await (await isolatedAdmin(statusRequest,detailsEnv({requireSignedURLs:true,readyToStream:true,duration:61.2,status:{state:'ready'}}),ctx())).json();
    assert.deepEqual(videoStatus,{state:'ready',durationSeconds:62});assert.doesNotMatch(JSON.stringify(videoStatus),/0123456789abcdef/);
    videoStatus=await (await isolatedAdmin(statusRequest,detailsEnv({requireSignedURLs:true,readyToStream:false,status:{state:'inprogress'}}),ctx())).json();assert.equal(videoStatus.state,'processing');
    videoStatus=await (await isolatedAdmin(statusRequest,detailsEnv({requireSignedURLs:true,readyToStream:false,status:{state:'error'}}),ctx())).json();assert.equal(videoStatus.state,'error');
    videoStatus=await (await isolatedAdmin(statusRequest,detailsEnv({requireSignedURLs:false,readyToStream:true}),ctx())).json();assert.equal(videoStatus.state,'private-required');
    assert.equal((await isolatedAdmin(req('/api/course-video/status?courseId=ai-starter&chapterId=missing'),enabled,ctx())).status,404);
    assert.equal((await isolatedAdmin(uploadReq(uploadBody),uploadEnv,ctx())).status,409);assert.equal(calls,1);
    assert.equal((await isolatedAdmin(post({...body,videoId:'ffffffffffffffffffffffffffffffff'}),enabled,ctx())).status,409);
    assert.equal(sqlite.prepare('SELECT stream_video_id FROM course_videos').get().stream_video_id,body.videoId);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='course.video-bind'").get().n,1);
  }finally{sqlite.close()}
});

test('隔離服務逐請求檢查 Access、身分、啟用狀態及資料庫角色',async()=>{
  const {sqlite,env}=fixture();try{
    assert.equal((await isolatedAdmin(req(),env,{})).status,403);
    assert.equal((await isolatedAdmin(req(),env,ctx('other@example.test'))).status,403);
    assert.equal((await isolatedAdmin(req(),env,ctx('owner@example.test','wrong'))).status,403);
    assert.equal((await isolatedAdmin(req(),env,{access:{aud:'aud',getIdentity:async()=>{throw Error('expired')}}})).status,403);
    assert.equal((await isolatedAdmin(req('/'),env,ctx())).status,200);
    assert.doesNotMatch(await (await isolatedAdmin(req('/'),env,ctx())).text(),/id="video-start"/);
    const videoUiEnv={...env,COURSE_VIDEO_ADMIN_ENABLED:'true'};
    assert.match(await (await isolatedAdmin(req('/'),videoUiEnv,ctx())).text(),/id="video-start"/);
    assert.equal((await isolatedAdmin(req('/admin-video.js'),videoUiEnv,ctx())).status,200);
    assert.notEqual((await isolatedAdmin(req('/admin-video.js'),env,ctx())).status,200);
    assert.equal((await isolatedAdmin(req('/admin-video.js'),videoUiEnv,ctx('other@example.test'))).status,403);
    const res=await isolatedAdmin(req(),env,ctx());assert.equal(res.status,200);assert.doesNotMatch(await res.text(),/password_hash|fake/);
    assert.equal((await isolatedAdmin(req('/api/catalog'),env,ctx())).status,200);
    for(const role of ['student','instructor']){sqlite.prepare('UPDATE users SET role=?').run(role);for(const path of ['/api/members','/api/catalog','/api/role'])assert.equal((await isolatedAdmin(req(path,{method:path.endsWith('role')?'POST':'GET'}),env,ctx())).status,403)}
    sqlite.prepare("UPDATE users SET role='admin',active=0").run();assert.equal((await isolatedAdmin(req(),env,ctx())).status,403);
    sqlite.prepare('DELETE FROM users').run();assert.equal((await isolatedAdmin(req(),env,ctx())).status,403);
  }finally{sqlite.close()}
});

test('隔離服務預設拒絕寫入、未知物件及偽造標頭',async()=>{
  const {sqlite,env}=fixture();try{
    assert.equal((await isolatedAdmin(req('/api/members',{headers:{'Cf-Access-Authenticated-User-Email':'owner@example.test'}}),env,{})).status,403);
    for(const path of ['/api/category','/api/course','/api/role']) assert.equal((await isolatedAdmin(req(path,{method:'POST'}),env,ctx())).status,403);
    for(const path of ['/api/entitlements','/api/members/other']) assert.equal((await isolatedAdmin(req(path,{method:'POST'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(req('/api/members/other'),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(req(),{...env,ADMIN_ACCESS_AUD:''},ctx())).status,403);
  }finally{sqlite.close()}
});

test('隔離寫入檢查來源、角色、目標及動作，並保留稽核',async()=>{
  const {sqlite,env}=fixture();try{
    sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)').run('learner','learner@example.test','測試學員','fake','student',1,1);
    const post=(path,body,headers={})=>req(path,{method:'POST',headers:{Origin:'https://admin.example.test','Content-Type':'application/json','X-PentaSkill-Client':'admin',...headers},body:JSON.stringify(body)});
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'},{Origin:'https://evil.example'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'},{'Sec-Fetch-Site':'cross-site'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'},{'Content-Type':'text/plain'}),env,ctx())).status,415);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'x'.repeat(33000)}),env,ctx())).status,413);
    assert.equal((await isolatedAdmin(post('/api/category',{id:'does-not-exist',name:'測試'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(post('/api/course',{id:'does-not-exist',categoryId:'category-1'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'learner',role:'admin',expectedRole:'student'}),env,ctx())).status,400);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'owner',role:'student',expectedRole:'instructor'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'missing',role:'student',expectedRole:'instructor'}),env,ctx())).status,404);
    assert.equal((await isolatedAdmin(post('/api/category',{name:'測試分類'}),env,ctx())).status,200);
    const category=sqlite.prepare('SELECT id FROM course_categories WHERE name=?').get('測試分類');
    const course={categoryId:category.id,title:'測試 AI 入門課程',price:'1800',coachingPrice:'5000',stage:'1',published:true};
    const created=await isolatedAdmin(post('/api/course',course),env,ctx());assert.equal(created.status,200);
    const {id}=await created.json();const original=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data);original.customField='preserved';sqlite.prepare('UPDATE courses SET data=? WHERE id=?').run(JSON.stringify(original),id);
    const catalog=await (await isolatedAdmin(req('/api/catalog'),env,ctx())).json();
    const revision=catalog.courses.find(c=>c.id===id).revision;
    assert.equal((await isolatedAdmin(post('/api/course',{...course,id,revision,title:'更新後測試課程'}),env,ctx())).status,200);
    assert.equal((await isolatedAdmin(post('/api/course',{...course,id,revision,title:'過時的測試課程'}),env,ctx())).status,409);
    assert.equal((await isolatedAdmin(post('/api/course',{...course,id,title:'沒有版本的測試課程'}),env,ctx())).status,409);
    const updated=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data);assert.equal(updated.title,'更新後測試課程');assert.equal(updated.customField,'preserved');
    // Simulate another writer between the server's read and its conditional update.
    const fresh=(await (await isolatedAdmin(req('/api/catalog'),env,ctx())).json()).courses.find(c=>c.id===id);
    const batch=env.DB.batch;let injected=false;
    env.DB.batch=async statements=>{if(!injected){injected=true;sqlite.prepare('UPDATE courses SET position=position+1 WHERE id=?').run(id)}return batch.call(env.DB,statements)};
    const auditBefore=sqlite.prepare('SELECT count(*) AS n FROM admin_audit').get().n;
    assert.equal((await isolatedAdmin(post('/api/course',{...course,id,revision:fresh.revision,title:'競爭中的課程'}),env,ctx())).status,409);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_audit').get().n,auditBefore);
    assert.equal(JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data).title,'更新後測試課程');
    env.DB.batch=batch;
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'learner',role:'instructor',expectedRole:'student'}),env,ctx())).status,200);
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'learner',role:'instructor',expectedRole:'student'}),env,ctx())).status,409);
    assert.equal(sqlite.prepare('SELECT role FROM users WHERE id=?').get('learner').role,'instructor');
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_audit').get().n,4);
    env.DB.batch=async statements=>{sqlite.prepare("UPDATE users SET role='admin' WHERE id='learner'").run();return batch.call(env.DB,statements)};
    assert.equal((await isolatedAdmin(post('/api/role',{userId:'learner',role:'student',expectedRole:'instructor'}),env,ctx())).status,409);
    assert.equal(sqlite.prepare('SELECT role FROM users WHERE id=?').get('learner').role,'admin');
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_audit').get().n,4);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM role_changes').get().n,1);
    env.DB.batch=batch;
    for(const role of ['student','instructor']) {
      sqlite.prepare('UPDATE users SET role=? WHERE id=?').run(role,'owner');
      for(const [path,body] of [['/api/category',{name:'越權'}],['/api/course',course],['/api/role',{userId:'learner',role:'student'}]]) assert.equal((await isolatedAdmin(post(path,body),env,ctx())).status,403);
    }
  }finally{sqlite.close()}
});

test('舊管理命名空間可用開關整體關閉，其他 API 保持運作',async()=>{
  const store={db:{},userFromToken:async()=>null};
  for(const path of ['/api/admin','/api/admin/','/api/admin/status','/api/admin/members','/api/admin/catalog','/api/admin/category','/api/admin/course','/api/admin/role','/api/admin/unknown']) for(const method of ['GET','POST']) assert.equal((await workerApi(req(path,{method}),store,{LEGACY_ADMIN_DISABLED:'true'})).status,404);
  assert.equal((await workerApi(req('/api/auth/session'),store,{LEGACY_ADMIN_DISABLED:'true'})).status,200);
});

test('隔離後台新增會員驗證身分、密碼與重複信箱並記錄稽核',async()=>{
  const {sqlite,env}=fixture();try{
    const post=body=>req('/api/member',{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)});
    const member={name:'測試會員',email:'New@Example.test',role:'student',password:'synthetic-password'};
    assert.equal((await isolatedAdmin(post({...member,role:'admin'}),env,ctx())).status,400);
    assert.equal((await isolatedAdmin(post({...member,password:'short'}),env,ctx())).status,400);
    assert.equal((await isolatedAdmin(post(member),env,ctx('other@example.test'))).status,403);
    const response=await isolatedAdmin(post(member),env,ctx());assert.equal(response.status,201);
    const user=sqlite.prepare('SELECT * FROM users WHERE email=?').get('new@example.test');
    assert.equal(user.role,'student');assert.equal(user.email_verified,0);assert.notEqual(user.password_hash,member.password);assert.equal(await verifyPassword(member.password,user.password_hash),true);
    assert.equal((await isolatedAdmin(post(member),env,ctx())).status,409);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='member.create'").get().n,1);
    assert.doesNotMatch(JSON.stringify(sqlite.prepare('SELECT detail FROM admin_audit').get()),/synthetic-password|new@example/);
  }finally{sqlite.close()}
});

test('會員編輯保護既有資料、驗證狀態及會話，並拒絕衝突',async()=>{
  const {sqlite,env}=fixture();try{
    const insert=sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,email_verified,created_at) VALUES (?,?,?,?,?,?,?,?)');
    insert.run('learner','old@example.test','原本姓名','fake','student',1,1,1);
    insert.run('other','other@example.test','另一會員','fake','student',1,0,1);
    sqlite.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').run('token','learner',9999999999999,1);
    const post=body=>req('/api/member/update',{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)});
    const expected={name:'原本姓名',email:'old@example.test',role:'student',active:true,emailVerified:true};
    const body={userId:'learner',name:'更新姓名',email:'new@example.test',role:'instructor',active:false,expected};
    assert.equal((await isolatedAdmin(post({...body,email:'other@example.test'}),env,ctx())).status,409);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='member.update'").get().n,0);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM sessions WHERE user_id='learner'").get().n,1);
    assert.equal((await isolatedAdmin(post({...body,userId:'owner'}),env,ctx())).status,403);
    assert.equal((await isolatedAdmin(post(body),env,ctx('other@example.test'))).status,403);
    assert.equal((await isolatedAdmin(post(body),env,ctx())).status,200);
    const user=sqlite.prepare('SELECT name,email,role,active,email_verified,password_hash FROM users WHERE id=?').get('learner');
    assert.deepEqual({...user},{name:'更新姓名',email:'new@example.test',role:'instructor',active:0,email_verified:0,password_hash:'fake'});
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM sessions').get().n,0);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM role_changes').get().n,1);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='member.update'").get().n,1);
    assert.doesNotMatch(sqlite.prepare("SELECT detail FROM admin_audit WHERE action='member.update'").get().detail,/example|姓名/);
    assert.equal((await isolatedAdmin(post(body),env,ctx())).status,409);
    const fresh={...body,expected:{name:'更新姓名',email:'new@example.test',role:'instructor',active:false,emailVerified:false}};
    assert.equal((await isolatedAdmin(post(fresh),env,ctx())).status,200);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='member.update'").get().n,1);
    const batch=env.DB.batch;env.DB.batch=async statements=>{sqlite.prepare("UPDATE users SET active=0 WHERE id='owner'").run();return batch.call(env.DB,statements)};
    assert.equal((await isolatedAdmin(post({...fresh,name:'不應寫入'}),env,ctx())).status,403);
    assert.equal(sqlite.prepare("SELECT name FROM users WHERE id='learner'").get().name,'更新姓名');
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='member.update'").get().n,1);
  }finally{sqlite.close()}
});

test('課程詳細欄位可編輯並保留未編輯的既有資料',async()=>{
  const {sqlite,env}=fixture();try{
    const catalog=await (await isolatedAdmin(req('/api/catalog'),env,ctx())).json(),course=catalog.courses[0];
    const old=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(course.id).data);
    const post=body=>req('/api/course',{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)});
    assert.equal((await isolatedAdmin(post({...course,details:{lessons:0}}),env,ctx())).status,400);
    assert.equal((await isolatedAdmin(post({...course,details:{description:'更新的課程介紹',instructor:'測試講師',lessons:15}}),env,ctx())).status,200);
    const updated=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(course.id).data);
    assert.equal(updated.description,'更新的課程介紹');assert.equal(updated.instructor,'測試講師');assert.equal(updated.lessons,15);
    assert.equal(updated.subtitle,old.subtitle);assert.deepEqual(updated.outcomes,old.outcomes);
    assert.equal((await isolatedAdmin(post({...course,details:{description:'過時內容'}}),env,ctx())).status,409);
  }finally{sqlite.close()}
});

test('章節與單元支援新增及改名，保留既有資料並拒絕未確認刪除',async()=>{
  const {sqlite,env}=fixture();try{
    const post=body=>req('/api/course',{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)});
    const outline=[{id:'chapter-a',title:'第一章',chapters:[{id:'unit-a',title:'第一單元'}]}];
    const input={title:'章節測試課程',categoryId:'category-1',stage:0,price:100,coachingPrice:200,published:false,outline};
    const created=await isolatedAdmin(post(input),env,ctx());assert.equal(created.status,200);const {id}=await created.json();
    const data=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data);assert.deepEqual(data.courseUnits,outline);assert.equal(data.lessons,1);
    data.courseUnits[0].privateMetadata='keep';data.courseUnits[0].chapters[0].mediaReference='keep';sqlite.prepare('UPDATE courses SET data=? WHERE id=?').run(JSON.stringify(data),id);
    const catalog=await (await isolatedAdmin(req('/api/catalog'),env,ctx())).json(),course=catalog.courses.find(c=>c.id===id);
    assert.equal((await isolatedAdmin(post({...course,outline:[]}),env,ctx())).status,409);
    assert.equal((await isolatedAdmin(post({...course,outline:[{id:'chapter-a',title:'章節',chapters:[]}]}),env,ctx())).status,409);
    assert.equal((await isolatedAdmin(post({...course,outline:[{id:'chapter-a',title:'章節',chapters:[{id:'unit-a',title:''}]}]}),env,ctx())).status,400);
    const next=[{id:'chapter-a',title:'更新章節',chapters:[{id:'unit-a',title:'更新單元'},{id:'unit-b',title:'新單元'}]}];
    assert.equal((await isolatedAdmin(post({...course,outline:next}),env,ctx())).status,200);
    const saved=JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data);
    assert.equal(saved.lessons,1);
    assert.equal(saved.courseUnits[0].privateMetadata,'keep');assert.equal(saved.courseUnits[0].chapters[0].mediaReference,'keep');
    assert.equal(saved.courseUnits[0].chapters[0].title,'更新單元');assert.equal(saved.courseUnits[0].chapters[1].title,'新單元');
    for(const invalid of [{chapters:[{id:'legacy',title:'舊資料',units:[]}]},{courseUnits:null}]){
      const preserved={...saved,...invalid};sqlite.prepare('UPDATE courses SET data=? WHERE id=?').run(JSON.stringify(preserved),id);
      const latest=(await (await isolatedAdmin(req('/api/catalog'),env,ctx())).json()).courses.find(c=>c.id===id);
      assert.notEqual((await isolatedAdmin(post({...latest,outline:next}),env,ctx())).status,200);
      assert.deepEqual(JSON.parse(sqlite.prepare('SELECT data FROM courses WHERE id=?').get(id).data),preserved);
    }
  }finally{sqlite.close()}
});

test('講師只管理本人課程，講師後台不回傳價格或管理資料',async()=>{
  const {sqlite,env}=fixture();try{
    const insert=sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)');
    insert.run('teacher-a','a@example.test','甲講師','fake','instructor',1,1);insert.run('teacher-b','b@example.test','乙講師','fake','instructor',1,1);
    const enabled={...env,INSTRUCTOR_ENABLED:'true',INSTRUCTOR_REVISION_KEY:'synthetic-key-0123456789-abcdef-987654'};
    const post=(path,body)=>req(path,{method:'POST',headers:{Origin:env.ADMIN_ORIGIN,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(body)});
    const teacher=ctx('a@example.test'),other=ctx('b@example.test');
    assert.equal((await isolatedAdmin(req('/'),env,teacher)).status,403);
    assert.equal((await isolatedAdmin(req('/'),{...enabled,INSTRUCTOR_REVISION_KEY:''},teacher)).status,403);
    const homepage=await isolatedAdmin(req('/'),enabled,teacher);assert.equal(homepage.status,200);assert.doesNotMatch(await homepage.text(),/價格|price|會員管理/);
    const script=await isolatedAdmin(req('/instructor-ui.js'),enabled,teacher);assert.equal(script.status,200);assert.doesNotMatch(await script.text(),/price|coachingPrice|\/api\/members/);
    for(const path of ['/api/catalog','/api/members','/admin-ui.js','/api/instructors'])assert.equal((await isolatedAdmin(req(path),enabled,teacher)).status,403);
    for(const path of ['/api/member','/api/member/update','/api/category','/api/course','/api/role'])assert.equal((await isolatedAdmin(post(path,{}),enabled,teacher)).status,403);
    assert.equal((await (await isolatedAdmin(req('/api/instructor/catalog'),enabled,teacher)).json()).courses.length,0);
    const newCourse={title:'講師測試課程',categoryId:'category-1',stage:0,details:{description:'課程說明'},outline:[{id:'unit-1',title:'單元一',chapters:[{id:'ch-1',title:'第一章'}]}]};
    for(const body of [{...newCourse,price:999},{...newCourse,published:true},{...newCourse,pricingPending:false},{...newCourse,details:{price:999}},{...newCourse,details:{instructor:'冒名'}},{...newCourse,instructorId:'teacher-b'}])assert.equal((await isolatedAdmin(post('/api/instructor/course',body),enabled,teacher)).status,403);
    const created=await isolatedAdmin(post('/api/instructor/course',newCourse),enabled,teacher);assert.equal(created.status,200);const {id}=await created.json();
    let row=sqlite.prepare('SELECT data,published FROM courses WHERE id=?').get(id),stored=JSON.parse(row.data);
    assert.equal(stored.instructorUserId,'teacher-a');assert.equal(stored.price,0);assert.equal(stored.coachingPrice,0);assert.equal(row.published,0);
    let list=await (await isolatedAdmin(req('/api/instructor/catalog'),enabled,teacher)).json();assert.equal(list.courses.length,1);assert.doesNotMatch(JSON.stringify(list),/price|coachingPrice|instructorUserId/);
    assert.equal((await (await isolatedAdmin(req('/api/instructor/catalog'),enabled,other)).json()).courses.length,0);
    const view=list.courses[0],update={id,revision:view.revision,title:'講師更新課程',categoryId:view.categoryId,stage:view.stage,details:{description:'新版說明'}};
    assert.equal((await isolatedAdmin(post('/api/instructor/course',update),enabled,other)).status,403);
    assert.equal((await isolatedAdmin(post('/api/instructor/course',update),enabled,teacher)).status,200);
    assert.equal((await isolatedAdmin(post('/api/instructor/course',update),enabled,teacher)).status,409);
    row=sqlite.prepare('SELECT data,published FROM courses WHERE id=?').get(id);stored=JSON.parse(row.data);assert.equal(stored.price,0);assert.equal(stored.coachingPrice,0);assert.equal(row.published,0);assert.equal(stored.instructorUserId,'teacher-a');assert.equal(stored.courseUnits[0].chapters[0].title,'第一章');
    const adminCatalog=await (await isolatedAdmin(req('/api/catalog'),enabled,ctx())).json(),legacy=adminCatalog.courses.find(c=>c.id==='ai-starter');
    sqlite.prepare("UPDATE users SET active=0 WHERE id='teacher-b'").run();
    assert.equal((await isolatedAdmin(post('/api/course',{...legacy,instructorId:'teacher-b'}),enabled,ctx())).status,409);
    sqlite.prepare("UPDATE users SET active=1 WHERE id='teacher-b'").run();
    assert.equal((await isolatedAdmin(post('/api/course',{...legacy,instructorId:'teacher-a'}),enabled,ctx())).status,200);
    list=await (await isolatedAdmin(req('/api/instructor/catalog'),enabled,teacher)).json();assert.equal(list.courses.length,2);
    let assigned=list.courses.find(c=>c.id==='ai-starter');assert.doesNotMatch(JSON.stringify(assigned),/price|coachingPrice/);
    const adminFresh=(await (await isolatedAdmin(req('/api/catalog'),enabled,ctx())).json()).courses.find(c=>c.id==='ai-starter');
    assert.equal((await isolatedAdmin(post('/api/course',{...adminFresh,price:adminFresh.price+1}),enabled,ctx())).status,200);
    const staleBody={id:assigned.id,revision:assigned.revision,title:'講師調整課程',categoryId:assigned.categoryId,stage:assigned.stage,details:{}};
    assert.equal((await isolatedAdmin(post('/api/instructor/course',staleBody),enabled,teacher)).status,409);
    assigned=(await (await isolatedAdmin(req('/api/instructor/catalog'),enabled,teacher)).json()).courses.find(c=>c.id==='ai-starter');
    const before=JSON.parse(sqlite.prepare("SELECT data FROM courses WHERE id='ai-starter'").get().data);
    assert.equal((await isolatedAdmin(post('/api/instructor/course',{...staleBody,revision:assigned.revision}),enabled,teacher)).status,200);
    const after=JSON.parse(sqlite.prepare("SELECT data FROM courses WHERE id='ai-starter'").get().data);assert.equal(after.price,before.price);assert.equal(after.coachingPrice,before.coachingPrice);assert.equal(after.published,before.published);
    const toReassign=(await (await isolatedAdmin(req('/api/catalog'),enabled,ctx())).json()).courses.find(c=>c.id==='ai-starter');
    assert.equal((await isolatedAdmin(post('/api/course',{...toReassign,instructorId:'teacher-b'}),enabled,ctx())).status,200);
    assert.equal((await isolatedAdmin(post('/api/instructor/course',{...staleBody,revision:assigned.revision}),enabled,teacher)).status,403);
    assert.equal((await (await isolatedAdmin(req('/api/instructor/catalog'),enabled,other)).json()).courses.length,1);
    const second=await isolatedAdmin(post('/api/instructor/course',{...newCourse,title:'待定價草稿課程'}),enabled,teacher);assert.equal(second.status,200);
    const draftId=(await second.json()).id,draft=(await (await isolatedAdmin(req('/api/catalog'),enabled,ctx())).json()).courses.find(c=>c.id===draftId);
    assert.equal(draft.pricingPending,true);assert.equal(draft.published,false);
    assert.equal((await isolatedAdmin(post('/api/course',{...draft,published:true}),enabled,ctx())).status,400);
    assert.equal(sqlite.prepare('SELECT published FROM courses WHERE id=?').get(draftId).published,0);
    assert.equal((await isolatedAdmin(post('/api/course',{...draft,published:true,confirmPricing:true}),enabled,ctx())).status,200);
    assert.equal(sqlite.prepare('SELECT published FROM courses WHERE id=?').get(draftId).published,1);
  }finally{sqlite.close()}
});
