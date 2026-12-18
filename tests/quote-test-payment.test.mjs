import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createQuoteTestCheckout,acceptQuoteTestNotification} from '../server/quote-test-payment.mjs';
import {checkMacValue,taipeiDate} from '../server/ecpay.mjs';
import {purchaseTermsVersion} from '../src/purchase-terms.js';
import {coachingExpiry} from '../server/coaching-credits.mjs';

test('專屬報價測試付款依歸屬及驗簽一次核發課程與六個月額度',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY, active INTEGER); CREATE TABLE courses(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a',1),('b',1),('admin',1); INSERT INTO courses VALUES('course')");
    for(const f of ['0008_coaching_quotes.sql','0009_coaching_credit_ledger.sql','0011_coaching_bookings.sql','0012_coaching_credit_lots.sql','0013_quote_test_orders.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
    const db={prepare(query){return {values:[],bind(...v){this.values=v;return this},async first(){return sql.prepare(query).get(...this.values)??null},async all(){return {results:sql.prepare(query).all(...this.values)}}}},async batch(statements){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
    const now=1800000000000,id='12345678-1234-4234-8234-123456789abc';
    sql.prepare('INSERT INTO coaching_quotes VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,'a','course','合成課程','合成報價',500,2,now+86400000,'admin',now-1000,null);
    const env={ECPAY_MODE:'stage',ECPAY_MERCHANT_ID:'test',ECPAY_HASH_KEY:'key',ECPAY_HASH_IV:'iv',ECPAY_SITE_ORIGIN:'https://test.example'};
    await assert.rejects(createQuoteTestCheckout(db,{id:'b'},id,env,purchaseTermsVersion,now));
    await assert.rejects(createQuoteTestCheckout(db,{id:'a'},id,env,'old',now));
    const checkout=await createQuoteTestCheckout(db,{id:'a'},id,env,purchaseTermsVersion,now);
    const retry=await createQuoteTestCheckout(db,{id:'a'},id,env,purchaseTermsVersion,now);assert.equal(retry.merchantTradeNo,checkout.merchantTradeNo);
    const body={MerchantID:'test',MerchantTradeNo:checkout.merchantTradeNo,TradeNo:'trade1',TradeAmt:'500',RtnCode:'1',SimulatePaid:'0',PaymentDate:taipeiDate(now)};
    const sign=p=>({...p,CheckMacValue:checkMacValue(p,'key','iv')});
    await assert.rejects(acceptQuoteTestNotification(db,{...sign(body),TradeAmt:'1'},env,now));
    assert.equal((await acceptQuoteTestNotification(db,sign({...body,RtnCode:'0'}),env,now)).paid,false);
    assert.equal(sql.prepare('SELECT count(*) AS n FROM coaching_credit_ledger').get().n,0);
    assert.equal((await acceptQuoteTestNotification(db,sign(body),env,now+86400000)).paid,true);
    assert.equal((await acceptQuoteTestNotification(db,sign(body),env,now+86400000)).paid,true);
    await assert.rejects(createQuoteTestCheckout(db,{id:'a'},id,env,purchaseTermsVersion,now+1000),e=>e.status===409);
    await assert.rejects(acceptQuoteTestNotification(db,sign({...body,TradeNo:'trade2'}),env,now+86400000));
    assert.equal(sql.prepare('SELECT count(*) AS n FROM quote_test_course_entitlements').get().n,1);
    const grant=sql.prepare('SELECT quantity,created_at FROM coaching_credit_ledger').get();assert.deepEqual({...grant},{quantity:2,created_at:now});
    assert.equal(sql.prepare('SELECT expires_at FROM coaching_credit_lots').get().expires_at,coachingExpiry(now));
    assert.equal(sql.prepare('SELECT terms_version FROM quote_test_orders').get().terms_version,purchaseTermsVersion);
    const add=sql.prepare('INSERT INTO coaching_quotes VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    const coaching='22345678-1234-4234-8234-123456789abc',recorded='32345678-1234-4234-8234-123456789abc',expired='42345678-1234-4234-8234-123456789abc';
    add.run(coaching,'a',null,null,'個教',600,3,now+100000,'admin',now-1000,null);
    add.run(recorded,'a','course','錄播','錄播',700,0,now+100000,'admin',now-1000,null);
    add.run(expired,'a',null,null,'過期',100,1,now,'admin',now-1000,null);
    await assert.rejects(createQuoteTestCheckout(db,{id:'a'},expired,env,purchaseTermsVersion,now));
    for(const [quote,amount,trade] of [[coaching,'600','trade3'],[recorded,'700','trade4']]){
      const order=await createQuoteTestCheckout(db,{id:'a'},quote,env,purchaseTermsVersion,now);
      await acceptQuoteTestNotification(db,sign({...body,MerchantTradeNo:order.merchantTradeNo,TradeNo:trade,TradeAmt:amount}),env,now);
    }
    assert.equal(sql.prepare('SELECT count(*) AS n FROM quote_test_course_entitlements').get().n,2);
    assert.equal(sql.prepare('SELECT sum(quantity) AS n FROM coaching_credit_ledger').get().n,5);
  }finally{sql.close()}
});
