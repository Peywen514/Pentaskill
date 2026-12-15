// Projection only; no instructor access is enabled by importing this module.
import { createHmac } from 'node:crypto';

const text=value=>typeof value==='string'?value:'';
const safeOutline=value=>Array.isArray(value)?value.map(unit=>({
  id:text(unit?.id),title:text(unit?.title),
  chapters:Array.isArray(unit?.chapters)?unit.chapters.map(chapter=>({id:text(chapter?.id),title:text(chapter?.title)})):[]
})):[];

export function instructorCourseView(row,secret) {
  if(typeof secret!=='string' || secret.length<32)throw new Error('Instructor revision key is not configured');
  const data=JSON.parse(row.data);
  const revision=createHmac('sha256',secret).update(JSON.stringify([row.id,row.data,row.category_id,row.published,row.featured,row.position,row.updated_at])).digest('hex');
  const outlineEditable=!Object.hasOwn(data,'chapters') && (data.courseUnits===undefined || (Array.isArray(data.courseUnits)&&data.courseUnits.every(u=>u&&typeof u.id==='string'&&typeof u.title==='string'&&Array.isArray(u.chapters)&&u.chapters.every(c=>c&&typeof c.id==='string'&&typeof c.title==='string'))));
  return {id:text(row.id),categoryId:text(row.category_id),category:text(row.category),title:text(data.title),
    subtitle:text(data.subtitle),description:text(data.description),instructor:text(data.instructor),duration:text(data.duration),
    stage:Number.isInteger(data.stage)?data.stage:0,lessons:Number.isSafeInteger(data.lessons)?data.lessons:1,
    published:row.published===1,courseUnits:outlineEditable?safeOutline(data.courseUnits):[],outlineEditable,revision};
}
