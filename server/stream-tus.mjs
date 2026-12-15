import {AuthError} from './auth-core.mjs';

// Credentials remain server-side. The one-time upload URL is itself sensitive.
export async function prepareTusUpload({accountId,apiToken,fileSize,maxDurationSeconds,creator},request=fetch){
  if(typeof accountId!=='string'||!/^[a-f0-9]{32}$/i.test(accountId)||typeof apiToken!=='string'||!apiToken.trim())throw new AuthError('影片上傳設定不完整',503);
  if(!Number.isSafeInteger(fileSize)||fileSize<=0||fileSize>30000000000||!Number.isSafeInteger(maxDurationSeconds)||maxDurationSeconds<1||maxDurationSeconds>86400||typeof creator!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(creator))throw new AuthError('影片上傳資料不正確');
  const metadata=`maxdurationseconds ${Buffer.from(String(maxDurationSeconds)).toString('base64')},requiresignedurls`;
  const response=await request(`https://api.cloudflare.com/client/v4/accounts/${accountId}/stream?direct_user=true`,{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${apiToken}`,'Tus-Resumable':'1.0.0','Upload-Length':String(fileSize),'Upload-Metadata':metadata,'Upload-Creator':creator}});
  if(response.status!==201)throw new AuthError('影片上傳服務暫時無法使用',503);
  const videoId=response.headers.get('stream-media-id');let uploadUrl;
  try{uploadUrl=new URL(response.headers.get('Location'))}catch{throw new AuthError('影片上傳服務回應不正確',503)}
  const host=uploadUrl.hostname;
  if(uploadUrl.protocol!=='https:'||uploadUrl.username||uploadUrl.password||!(host==='videodelivery.net'||host.endsWith('.videodelivery.net')||host==='cloudflarestream.com'||host.endsWith('.cloudflarestream.com'))||typeof videoId!=='string'||!/^[a-f0-9]{32}$/i.test(videoId))throw new AuthError('影片上傳服務回應不正確',503);
  return {uploadURL:uploadUrl.href,videoId};
}
