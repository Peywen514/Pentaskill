import test from 'node:test';
import assert from 'node:assert/strict';
import { instructorCourseView } from '../server/instructor-course-view.mjs';

test('講師課程資料以白名單輸出，價格與額外資料不洩漏',()=>{
  const secret='synthetic-only-key-0123456789abcdef';
  const data={title:'測試課程',price:198765,coachingPrice:498765,privateCost:765432,courseUnits:[{id:'u1',title:'第一單元',hiddenPrice:765432,chapters:[{id:'c1',title:'第一章',secret:'private-data'}]}]};
  const row={id:'course',data:JSON.stringify(data),category_id:'cat',category:'分類',published:0,featured:0,position:1,updated_at:1};
  const view=instructorCourseView(row,secret),serialized=JSON.stringify(view);
  assert.doesNotMatch(serialized,/198765|498765|765432|private-data|price|Price|Cost/);
  assert.deepEqual(view.courseUnits,[{id:'u1',title:'第一單元',chapters:[{id:'c1',title:'第一章'}]}]);
  assert.notEqual(view.revision,instructorCourseView({...row,data:JSON.stringify({...data,price:198766})},secret).revision);
  assert.notEqual(view.revision,instructorCourseView(row,'different-synthetic-key-0123456789abcdef').revision);
  assert.throws(()=>instructorCourseView(row,''));
  const legacy=instructorCourseView({...row,data:JSON.stringify({...data,chapters:[{id:'old',title:'舊章節',units:[]}]})},secret);
  assert.equal(legacy.outlineEditable,false);
  assert.deepEqual(legacy.courseUnits,[]);
});
