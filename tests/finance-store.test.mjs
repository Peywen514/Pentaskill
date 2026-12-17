import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {isolatedAdmin} from '../server/admin-isolated.mjs';
import {workerApi} from '../server/worker.mjs';
import {D1AuthStore} from '../server/d1-store.mjs';

function fixture(){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
  for(const name of ['0001_members.sql','0002_learning.sql','0004_ecpay_orders.sql','0007_finance.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const db={prepare(sql){return {values:[],bind(...values){this.values=values;return this},async first(){return sqlite.prepare(sql).get(...this.values)??null},async all(){return {results:sqlite.prepare(sql).all(...this.values)}},async run(){sqlite.prepare(sql).run(...this.values);return {results:[]}}}},async batch(statements){sqlite.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.all());sqlite.exec('COMMIT');return result}catch(error){sqlite.exec('ROLLBACK');throw error}}};
  const insert=sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,active,created_at) VALUES (?,?,?,?,?,?,?)');
  insert.run('owner','owner@example.test','管理員','synthetic','admin',1,1);insert.run('teacher','teacher@example.test','講師甲','synthetic','instructor',1,1);insert.run('employee','employee@example.test','員工乙','synthetic','student',1,1);insert.run('other','other@example.test','其他帳號','synthetic','student',1,1);
  sqlite.prepare('INSERT INTO course_categories(id,name,position) VALUES (?,?,?)').run('cat','測試分類',1);sqlite.prepare('INSERT INTO courses(id,category_id,data,updated_at) VALUES (?,?,?,?)').run('course','cat',JSON.stringify({title:'合成課程'}),1);
  return {sqlite,db,env:{DB:db,ADMIN_EMAIL:'owner@example.test',ADMIN_ACCESS_AUD:'aud',ADMIN_ORIGIN:'https://admin.example.test',FINANCE_ENABLED:'true'}};
}
const context=email=>({access:{aud:'aud',getIdentity:async()=>({email})}});
const get=path=>new Request('https://admin.example.test'+path);
const post=(path,data,origin='https://admin.example.test')=>new Request('https://admin.example.test'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-PentaSkill-Client':'admin'},body:JSON.stringify(data)});

test('財務帳本僅經隔離管理員寫入，統計分類並限制個人只能看自己的薪資',async()=>{
  const {sqlite,db,env}=fixture();try{
    const admin=context('owner@example.test'),other=context('teacher@example.test'),path='/api/finance/record';
    assert.match(await (await isolatedAdmin(get('/'),env,admin)).text(),/薪資與月度統計/);
    assert.doesNotMatch(await (await isolatedAdmin(get('/'),{...env,FINANCE_ENABLED:'false'},admin)).text(),/薪資與月度統計/);
    assert.equal((await isolatedAdmin(get('/finance-ui.js'),env,other)).status,403);
    const entries=[{month:'2026-12',kind:'income',incomeType:'recorded',amount:100000},{month:'2026-12',kind:'instructor',payeeUserId:'teacher',payMethod:'hourly',workedMinutes:60,hourlyRate:20000,note:'合成講師薪資'},{month:'2026-12',kind:'employee',payeeUserId:'employee',amount:30000,note:'合成員工薪資'},{month:'2026-12',kind:'expense',amount:5000},{month:'2027-01',kind:'employee',payeeUserId:'employee',amount:7000}];
    assert.equal((await isolatedAdmin(post(path,entries[0]),{...env,FINANCE_ENABLED:'false'},admin)).status,503);
    assert.equal((await isolatedAdmin(post(path,entries[0]),env,other)).status,403);
    assert.equal((await isolatedAdmin(post(path,entries[0],'https://evil.example'),env,admin)).status,403);
    assert.equal((await isolatedAdmin(post(path,{...entries[1],payeeUserId:'missing'}),env,admin)).status,404);
    assert.equal((await isolatedAdmin(post(path,{...entries[1],payeeUserId:'employee'}),env,admin)).status,404);
    assert.equal((await isolatedAdmin(post(path,{...entries[0],amount:-1}),env,admin)).status,400);
    assert.equal((await isolatedAdmin(post(path,{...entries[0],incomeType:'unknown'}),env,admin)).status,400);
    assert.equal((await isolatedAdmin(post(path,{...entries[1],amount:1}),env,admin)).status,400);
    assert.equal((await isolatedAdmin(post(path,{...entries[0],courseId:'missing'}),env,admin)).status,404);
    entries[0].courseId='course';
    for(const entry of entries)assert.equal((await isolatedAdmin(post(path,entry),env,admin)).status,200);
    const report=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json();
    assert.equal(report.records.length,4);assert.deepEqual(report.summary,{month:'2026-12',income:100000,instructorPayroll:20000,employeePayroll:30000,otherExpenses:5000,surplus:45000});
    assert.equal(report.incomeByType.recorded,100000);
    assert.equal(report.records.find(row=>row.kind==='income').courseTitle,'合成課程');
    assert.equal((await isolatedAdmin(get('/api/finance?month=2026-12'),env,other)).status,403);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='finance.record-create'").get().n,5);
    assert.doesNotMatch(JSON.stringify(sqlite.prepare("SELECT detail FROM admin_audit WHERE action='finance.record-create'").all()),/20000|講師薪資/);
    const store=new D1AuthStore(db),teacher=await store.createSession('teacher'),employee=await store.createSession('employee'),stranger=await store.createSession('other');
    const salary=token=>workerApi(new Request('https://site.example/api/finance/my-salary?month=2026-12',{headers:{Cookie:token?'__Host-pentaskill_session='+token:''}}),store,{FINANCE_ENABLED:'true'});
    assert.equal((await salary('')).status,401);
    const teacherRows=(await (await salary(teacher)).json()).records,employeeRows=(await (await salary(employee)).json()).records;
    assert.equal(teacherRows.length,1);assert.equal(teacherRows[0].amount,20000);assert.doesNotMatch(JSON.stringify(teacherRows),/員工薪資|30000/);
    assert.equal(employeeRows.length,1);assert.equal(employeeRows[0].amount,30000);const strangerReport=await (await salary(stranger)).json();assert.equal(strangerReport.eligible,false);assert.deepEqual(strangerReport.records,[]);
    const employeeRecord=report.records.find(record=>record.kind==='employee');
    assert.equal((await isolatedAdmin(post('/api/finance/void',{id:employeeRecord.id,reason:'輸入有誤'}),env,other)).status,403);
    assert.equal((await isolatedAdmin(post('/api/finance/void',{id:employeeRecord.id,reason:'輸入有誤'}),env,admin)).status,200);
    assert.equal((await isolatedAdmin(post('/api/finance/void',{id:employeeRecord.id,reason:'重複'}),env,admin)).status,409);
    const corrected=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json();assert.equal(corrected.summary.employeePayroll,0);assert.equal(corrected.summary.surplus,75000);assert.ok(corrected.records.find(record=>record.id===employeeRecord.id).voidedAt);
    assert.deepEqual((await (await salary(employee)).json()).records,[]);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='finance.record-void'").get().n,1);
    sqlite.prepare("UPDATE users SET active=0 WHERE id='teacher'").run();assert.equal((await salary(teacher)).status,401);
  }finally{sqlite.close()}
});

test('僅隔離測試環境自動統計已付款測試訂單，不寫入正式財務帳本',async()=>{
  const {sqlite,env}=fixture();try{
    const insert=sqlite.prepare('INSERT INTO payment_orders(merchant_trade_no,user_id,course_id,course_title,amount,status,created_at,paid_at,ecpay_trade_no) VALUES (?,?,?,?,?,?,?,?,?)');
    insert.run('before','employee','course','合成課程',100,'paid',1,Date.parse('2026-11-30T15:59:59Z'),'trade1');
    insert.run('paid1','employee','course','合成課程',1000,'paid',1,Date.parse('2026-11-30T16:00:00Z'),'trade2');
    insert.run('paid2','teacher','course','合成課程',2000,'paid',1,Date.parse('2026-12-31T15:59:59Z'),'trade3');
    insert.run('after','employee','course','合成課程',4000,'paid',1,Date.parse('2026-12-31T16:00:00Z'),'trade4');
    insert.run('pending','employee','course','合成課程',8000,'pending',1,null,null);
    const request=get('/api/finance/stage-sales?month=2026-12'),admin=context('owner@example.test');
    assert.equal((await isolatedAdmin(request,env,admin)).status,503);
    const stage={...env,ECPAY_MODE:'stage',FINANCE_TEST_SALES_ENABLED:'true'};
    assert.match(await (await isolatedAdmin(get('/'),stage,admin)).text(),/測試付款銷售統計/);
    assert.doesNotMatch(await (await isolatedAdmin(get('/'),{...stage,ECPAY_MODE:'production'},admin)).text(),/測試付款銷售統計/);
    assert.equal((await isolatedAdmin(request,stage,context('teacher@example.test'))).status,403);
    assert.equal((await isolatedAdmin(request,{...stage,ECPAY_MODE:'production'},admin)).status,503);
    const result=await (await isolatedAdmin(request,stage,admin)).json();
    assert.deepEqual(result,{month:'2026-12',environment:'stage',courses:[{courseId:'course',title:'合成課程',count:2,amount:3000}]});
    assert.doesNotMatch(JSON.stringify(result),/employee|teacher|trade/);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM finance_records').get().n,0);
  }finally{sqlite.close()}
});

test('不同正式收入來源依月份分開統計，作廢後保留紀錄但不納入盈餘',async()=>{
  const {sqlite,env}=fixture();try{
    const admin=context('owner@example.test'),ids=[];
    for(const [incomeType,amount] of [['recorded',1000],['individual',2000],['custom',3000],['dispatch',4000],['other',5000]]){
      const result=await isolatedAdmin(post('/api/finance/record',{month:'2026-12',kind:'income',incomeType,amount}),env,admin);assert.equal(result.status,200);ids.push((await result.json()).id);
    }
    let report=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json();
    assert.deepEqual(report.incomeByType,{recorded:1000,individual:2000,custom:3000,dispatch:4000,other:5000});assert.equal(report.summary.income,15000);
    assert.equal((await isolatedAdmin(post('/api/finance/void',{id:ids[3],reason:'測試更正'}),env,admin)).status,200);
    report=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json();assert.equal(report.incomeByType.dispatch,0);assert.equal(report.summary.income,11000);assert.equal(report.records.length,5);
    assert.equal((await (await isolatedAdmin(get('/api/finance?month=2027-01'),env,admin)).json()).summary.income,0);
  }finally{sqlite.close()}
});

test('鐘點費在伺服器端按分鐘計算並無條件進位，不能由瀏覽器指定金額',async()=>{
  const {sqlite,env}=fixture();try{
    const admin=context('owner@example.test'),entry={month:'2026-12',kind:'instructor',payMethod:'hourly',payeeUserId:'teacher',courseId:'course',workedMinutes:1,hourlyRate:100};
    assert.equal((await isolatedAdmin(post('/api/finance/record',{...entry,amount:1}),env,admin)).status,400);
    assert.equal((await isolatedAdmin(post('/api/finance/record',entry),env,admin)).status,200);
    const record=sqlite.prepare('SELECT amount,worked_minutes,hourly_rate,pay_method FROM finance_records').get();
    assert.deepEqual({...record},{amount:2,worked_minutes:1,hourly_rate:100,pay_method:'hourly'});
  }finally{sqlite.close()}
});

test('上架錄播收入自動提列指派講師 20%，鐘點費可並存，作廢收入連動作廢分潤',async()=>{
  const {sqlite,env}=fixture();try{
    sqlite.prepare("UPDATE courses SET data=?,published=1 WHERE id='course'").run(JSON.stringify({title:'合成課程',instructorUserId:'teacher'}));
    const admin=context('owner@example.test'),income={month:'2026-12',kind:'income',incomeType:'recorded',courseId:'course',amount:101};
    const result=await isolatedAdmin(post('/api/finance/record',income),env,admin);assert.equal(result.status,200);const created=await result.json();assert.equal(created.shareCreated,true);
    let report=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json(),share=report.records.find(row=>row.payMethod==='share');
    assert.equal(share.amount,21);assert.equal(share.payeeUserId,'teacher');assert.equal(report.summary.surplus,80);
    assert.equal((await isolatedAdmin(post('/api/finance/record',{month:'2026-12',kind:'instructor',payMethod:'hourly',payeeUserId:'teacher',courseId:'course',workedMinutes:60,hourlyRate:100}),env,admin)).status,200);
    report=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json();assert.equal(report.summary.instructorPayroll,121);assert.equal(report.summary.surplus,-20);
    assert.equal((await isolatedAdmin(post('/api/finance/void',{id:share.id,reason:'測試'}),env,admin)).status,409);
    assert.equal((await isolatedAdmin(post('/api/finance/void',{id:created.id,reason:'取消收入'}),env,admin)).status,200);
    report=await (await isolatedAdmin(get('/api/finance?month=2026-12'),env,admin)).json();assert.equal(report.summary.income,0);assert.equal(report.summary.instructorPayroll,100);assert.equal(report.summary.surplus,-100);assert.ok(report.records.find(row=>row.id===share.id).voidedAt);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='finance.share-void'").get().n,1);
  }finally{sqlite.close()}
});

test('錄播收入先建立後指派講師時，可安全補產一次分潤',async()=>{
  const {sqlite,env}=fixture();try{
    const admin=context('owner@example.test'),entry={month:'2026-12',kind:'income',incomeType:'recorded',courseId:'course',amount:101};
    const created=await (await isolatedAdmin(post('/api/finance/record',entry),env,admin)).json();assert.equal(created.shareCreated,false);
    const reconcile=()=>post('/api/finance/share/reconcile',{incomeId:created.id});
    assert.equal((await isolatedAdmin(reconcile(),env,admin)).status,409);
    assert.equal((await isolatedAdmin(reconcile(),env,context('teacher@example.test'))).status,403);
    sqlite.prepare("UPDATE courses SET data=?,published=1 WHERE id='course'").run(JSON.stringify({title:'合成課程',instructorUserId:'teacher'}));
    assert.deepEqual(await (await isolatedAdmin(reconcile(),env,admin)).json(),{created:true});
    assert.deepEqual(await (await isolatedAdmin(reconcile(),env,admin)).json(),{created:false});
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM finance_records WHERE pay_method='share'").get().n,1);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='finance.share-create'").get().n,1);
  }finally{sqlite.close()}
});
