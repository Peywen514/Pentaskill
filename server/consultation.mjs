import {AuthError} from './auth-core.mjs';

export async function submitConsultation(input,env,send=fetch){
  if(env.CONSULTATION_ENABLED!=='true'||typeof env.CONSULTATION_SCRIPT_URL!=='string')throw new AuthError('諮詢表單尚未開放，請先透過 LINE 聯絡我們',503);
  let endpoint;try{endpoint=new URL(env.CONSULTATION_SCRIPT_URL)}catch{throw new AuthError('諮詢服務設定不完整',503)}
  if(endpoint.protocol!=='https:'||endpoint.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname)||endpoint.search||endpoint.hash||endpoint.username||endpoint.password)throw new AuthError('諮詢服務設定不完整',503);
  const limits={name:50,phone:40,email:254,identity:100,course:160,goal:160,experience:160,timePerWeek:100,priorityHelp:160,notes:1000};
  const data={type:'lead',status:'新進諮詢'};
  for(const [key,max] of Object.entries(limits)){
    const value=input[key]??'';if(typeof value!=='string'||value.trim().length>max)throw new AuthError('表單資料格式不正確');
    const text=value.trim();data[key]=/^[=+\-@\t\r]/.test(text)?"'"+text:text;
  }
  if(!data.name||!data.phone||!data.email||!data.course||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))throw new AuthError('請填寫姓名、電話、有效電子郵件和課程');
  let response;
  try{response=await send(endpoint.href,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)})}catch{throw new AuthError('暫時無法確認送出結果，請先聯絡我們',502)}
  if(!response.ok)throw new AuthError('暫時無法確認送出結果，請先聯絡我們',502);
  let result;try{result=await response.json()}catch{throw new AuthError('暫時無法確認送出結果，請先聯絡我們',502)}
  if(result?.status!=='success')throw new AuthError('暫時無法確認送出結果，請先聯絡我們',502);
  return {ok:true};
}
