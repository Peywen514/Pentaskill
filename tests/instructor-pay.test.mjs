import test from 'node:test';
import assert from 'node:assert/strict';
import {instructorShareExact,hourlyPayExact,roundPayUp} from '../server/instructor-pay.mjs';

test('講師分潤為實收的五分之一，先保留精確餘數等待整元規則',()=>{
  assert.deepEqual(instructorShareExact(10000),{wholeTwd:2000,fractionNumerator:0,fractionDenominator:5});
  assert.deepEqual(instructorShareExact(101),{wholeTwd:20,fractionNumerator:1,fractionDenominator:5});
  assert.equal(roundPayUp(instructorShareExact(101)),21);assert.equal(roundPayUp(instructorShareExact(100)),20);
  assert.throws(()=>instructorShareExact(-1));assert.throws(()=>instructorShareExact(1.2));
});

test('講師鐘點費以分鐘和整元時薪計算，不使用浮點時數',()=>{
  assert.deepEqual(hourlyPayExact(90,1000),{wholeTwd:1500,fractionNumerator:0,fractionDenominator:60});
  assert.deepEqual(hourlyPayExact(1,100),{wholeTwd:1,fractionNumerator:40,fractionDenominator:60});
  assert.equal(roundPayUp(hourlyPayExact(1,100)),2);assert.equal(roundPayUp(hourlyPayExact(90,1000)),1500);
  assert.throws(()=>hourlyPayExact(0,1000));assert.throws(()=>hourlyPayExact(60,0));assert.throws(()=>hourlyPayExact(1.5,100));
});
