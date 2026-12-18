import { AuthError } from './auth-core.mjs';

const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
function checkEnabled(env){if(env.COURSE_VIDEO_ENABLED!=='true'||!env.STREAM || typeof env.STREAM.video!=='function')throw new AuthError('課程影片尚未開放',503)}
async function requireAccess(db,user,courseId,env){
  const access=await db.prepare('SELECT 1 AS found FROM course_entitlements WHERE user_id=? AND course_id=? AND revoked_at IS NULL UNION ALL SELECT 1 AS found FROM payment_entitlements WHERE user_id=? AND course_id=? AND revoked_at IS NULL LIMIT 1').bind(user.id,courseId,user.id,courseId).first();
  if(!access){if(env.CLOUD_PREVIEW==='true'&&env.QUOTE_TEST_PAYMENTS_ENABLED==='true'&&env.ECPAY_MODE==='stage'){const quote=await db.prepare('SELECT 1 AS found FROM quote_test_course_entitlements WHERE user_id=? AND course_id=? AND revoked_at IS NULL LIMIT 1').bind(user.id,courseId).first();if(quote)return}throw new AuthError('尚未取得課程觀看權限',403)}
}
export async function courseVideoOutline(db,user,courseId,env){
  checkEnabled(env);
  if(!validId(courseId))throw new AuthError('課程不正確');
  await requireAccess(db,user,courseId,env);
  const host=env.STREAM_PLAYER_HOST;
  if(typeof host!=='string'||!/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(host))throw new AuthError('影片播放設定不完整',503);
  const row=await db.prepare('SELECT data FROM courses WHERE id=?').bind(courseId).first();
  if(!row)throw new AuthError('課程不存在',404);
  const data=JSON.parse(row.data),units=data.courseUnits;
  if(!Array.isArray(units)||units.length>30)throw new AuthError('課程章節尚未提供',404);
  const seen=new Set();let count=0;
  const outline=units.map(unit=>{
    if(!unit||!validId(unit.id)||typeof unit.title!=='string'||unit.title.length>80||!Array.isArray(unit.chapters))throw new AuthError('課程章節格式不正確',503);
    return {id:unit.id,title:unit.title,chapters:unit.chapters.map(chapter=>{
      if(!chapter||!validId(chapter.id)||seen.has(chapter.id)||typeof chapter.title!=='string'||chapter.title.length>80||++count>100)throw new AuthError('課程章節格式不正確',503);
      seen.add(chapter.id);return {id:chapter.id,title:chapter.title};
    })};
  });
  return {title:typeof data.title==='string'?data.title.slice(0,80):'課程',units:outline,playerHost:host};
}
// Disabled unless explicitly configured; do not expose provider IDs in catalog data.
export async function authorizeVideo(db,user,courseId,chapterId,env,now=Date.now()) {
  checkEnabled(env);
  if(!validId(courseId)||!validId(chapterId))throw new AuthError('課程或章節不正確');
  await requireAccess(db,user,courseId,env);
  const row=await db.prepare('SELECT c.data,v.stream_video_id FROM courses c JOIN course_videos v ON v.course_id=c.id WHERE c.id=? AND v.chapter_id=?').bind(courseId,chapterId).first();
  if(!row)throw new AuthError('影片尚未提供',404);
  const data=JSON.parse(row.data);
  if(!Array.isArray(data.courseUnits)||!data.courseUnits.some(unit=>Array.isArray(unit?.chapters)&&unit.chapters.some(chapter=>chapter?.id===chapterId)))throw new AuthError('影片尚未提供',404);
  if(!/^[a-f0-9]{32}$/i.test(row.stream_video_id))throw new AuthError('影片設定不正確',503);
  const video=env.STREAM.video(row.stream_video_id),details=await video.details();
  if(details.requireSignedURLs!==true||details.readyToStream!==true)throw new AuthError('影片尚未準備完成',503);
  const expiresAt=Math.floor(now/1000)+900;
  const token=await video.generateToken({expiresAt,downloadable:false});
  if(typeof token!=='string'||!token)throw new AuthError('影片暫時無法播放',503);
  return {token,expiresAt};
}

export async function courseVideoDuration(db,user,courseId,env){
  checkEnabled(env);if(!validId(courseId))throw new AuthError('課程不正確');
  await requireAccess(db,user,courseId,env);
  const course=await db.prepare('SELECT data FROM courses WHERE id=?').bind(courseId).first();
  if(!course)throw new AuthError('課程不存在',404);
  const data=JSON.parse(course.data);
  if(!Array.isArray(data.courseUnits))return {durationSeconds:null};
  const ids=new Set();
  for(const unit of data.courseUnits){if(!Array.isArray(unit?.chapters))return {durationSeconds:null};for(const chapter of unit.chapters){if(!validId(chapter?.id)||ids.has(chapter.id))return {durationSeconds:null};ids.add(chapter.id)}}
  if(ids.size>100)return {durationSeconds:null};
  const rows=await db.prepare('SELECT chapter_id,stream_video_id FROM course_videos WHERE course_id=?').bind(courseId).all();
  const videos=rows.results.filter(row=>ids.has(row.chapter_id));
  if(!videos.length||videos.some(row=>!/^[a-f0-9]{32}$/i.test(row.stream_video_id)))return {durationSeconds:null};
  let total=0;
  for(let index=0;index<videos.length;index+=5){
    const details=await Promise.all(videos.slice(index,index+5).map(row=>env.STREAM.video(row.stream_video_id).details()));
    for(const video of details){if(video.requireSignedURLs!==true||!Number.isFinite(video.duration)||video.duration<0)return {durationSeconds:null};total+=video.duration}
  }
  return {durationSeconds:Math.ceil(total)};
}
