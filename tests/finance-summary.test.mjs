import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeFinance} from '../server/finance-summary.mjs';

test('每月統計區分講師、員工與其他支出，只計算所選月份',()=>{
  const entries=[{month:'2026-12',kind:'income',amount:100000},{month:'2026-12',kind:'instructor',amount:20000},{month:'2026-12',kind:'employee',amount:30000},{month:'2026-12',kind:'expense',amount:5000},{month:'2027-01',kind:'income',amount:900000}];
  assert.deepEqual(summarizeFinance('2026-12',entries),{month:'2026-12',income:100000,instructorPayroll:20000,employeePayroll:30000,otherExpenses:5000,surplus:45000});
  assert.equal(summarizeFinance('2027-02',[{month:'2027-02',kind:'expense',amount:10}]).surplus,-10);
});

test('拒絕不合法月份、類別、金額與加總溢位',()=>{
  assert.throws(()=>summarizeFinance('2026-13',[]));
  assert.throws(()=>summarizeFinance('2026-12',[{month:'2026-12',kind:'income',amount:-1}]));
  assert.throws(()=>summarizeFinance('2026-12',[{month:'2026-12',kind:'income',amount:1.5}]));
  assert.throws(()=>summarizeFinance('2026-12',[{month:'2026-12',kind:'unknown',amount:1}]));
  assert.throws(()=>summarizeFinance('2026-12',[{month:'2026-12',kind:'income',amount:Number.MAX_SAFE_INTEGER},{month:'2026-12',kind:'income',amount:1}]));
});
