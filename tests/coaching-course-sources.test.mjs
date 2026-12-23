import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {listRequestCourseSources} from '../server/coaching-course-sources.mjs';

test('課程講師參考只顯示該學員有效剩餘堂數，核對已付款與未撤銷權益',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec(`CREATE TABLE coaching_requests(id TEXT,user_id TEXT,status TEXT);
      CREATE TABLE coaching_credit_ledger(id TEXT,user_id TEXT,kind TEXT,quantity INTEGER,reference_id TEXT,created_at INTEGER);
      CREATE TABLE coaching_credit_lots(grant_id TEXT,expires_at INTEGER);
      CREATE TABLE coaching_credit_allocations(booking_id TEXT,grant_id TEXT);
      CREATE TABLE quote_test_orders(merchant_trade_no TEXT,user_id TEXT,status TEXT,credits INTEGER,course_id TEXT,course_title TEXT);
      CREATE TABLE quote_test_course_entitlements(merchant_trade_no TEXT,user_id TEXT,course_id TEXT,revoked_at INTEGER);
      CREATE TABLE courses(id TEXT,data TEXT);CREATE TABLE users(id TEXT,name TEXT,role TEXT,active INTEGER);
      INSERT INTO coaching_requests VALUES('r','s','pending'),('other','other','pending');
      INSERT INTO coaching_credit_ledger VALUES('g','s','grant',2,'order',1),('manual','s','grant',1,'manual',1),('expired','s','grant',1,'expired',1),('foreign','other','grant',5,'other',1);
      INSERT INTO coaching_credit_lots VALUES('g',2000),('manual',3000),('expired',900),('foreign',2000);
      INSERT INTO coaching_credit_allocations VALUES('b','g');
      INSERT INTO quote_test_orders VALUES('order','s','paid',2,'course','合成課程');
      INSERT INTO quote_test_course_entitlements VALUES('order','s','course',NULL);
      INSERT INTO courses VALUES('course','{"instructorUserId":"t"}');INSERT INTO users VALUES('t','合成講師','instructor',1);`);
    const db={prepare(query){return {bind(...values){this.values=values;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}}};
    let data=await listRequestCourseSources(db,'r',1000);assert.equal(data.sources.length,2);
    assert.deepEqual(data.sources[0],{grantId:'g',remaining:1,expiresAt:2000,courseTitle:'合成課程',instructorName:'合成講師',courseVerified:true});
    assert.equal(data.sources[1].courseVerified,false);assert.equal(data.sources[1].instructorName,null);
    sql.exec("UPDATE quote_test_course_entitlements SET revoked_at=1000 WHERE merchant_trade_no='order'");
    data=await listRequestCourseSources(db,'r',1000);assert.equal(data.sources[0].courseVerified,false);assert.equal(data.sources[0].instructorName,null);
    sql.exec("UPDATE quote_test_course_entitlements SET revoked_at=NULL; UPDATE users SET active=0 WHERE id='t'");
    data=await listRequestCourseSources(db,'r',1000);assert.equal(data.sources[0].courseVerified,true);assert.equal(data.sources[0].instructorName,null);
    await assert.rejects(listRequestCourseSources(db,'missing',1000),e=>e.status===404);
  }finally{sql.close()}
});
