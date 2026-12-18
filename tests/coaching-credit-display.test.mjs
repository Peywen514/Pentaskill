import test from 'node:test';
import assert from 'node:assert/strict';
import {coachingCreditSummary} from '../src/coaching-credit-display.js';

test('個教堂數支援新舊預覽回應，資料缺漏時不顯示 undefined',()=>{
  assert.equal(coachingCreditSummary({available:0,reserved:0,used:0}),'可預約 0 堂 · 已使用 0 堂 · 剩餘 0 堂');
  assert.equal(coachingCreditSummary({available:3,reserved:2,used:4}),'可預約 3 堂 · 已使用 4 堂 · 剩餘 5 堂');
  assert.equal(coachingCreditSummary({available:3,used:4,remaining:6}),'可預約 3 堂 · 已使用 4 堂 · 剩餘 6 堂');
  assert.equal(coachingCreditSummary({available:3,used:4}),'堂數暫時無法載入，請稍後再試。');
});
