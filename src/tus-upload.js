import {Upload} from 'tus-js-client';

// The caller keeps the one-time URL and selected file in memory; never log them.
export function createResumableUpload({file,uploadURL,onProgress=()=>{},onSuccess=()=>{},onError=()=>{},UploadClass=Upload}) {
  if(!file||!Number.isSafeInteger(file.size)||file.size<=0||file.size>30000000000)throw new Error('影片大小不正確');
  let url;try{url=new URL(uploadURL)}catch{throw new Error('上傳網址不正確')}
  const host=url.hostname;
  if(url.protocol!=='https:'||url.username||url.password||!(host==='videodelivery.net'||host.endsWith('.videodelivery.net')||host==='cloudflarestream.com'||host.endsWith('.cloudflarestream.com')))throw new Error('上傳網址不正確');
  const upload=new UploadClass(file,{uploadUrl:url.href,chunkSize:10*1024*1024,retryDelays:[0,3000,5000,10000,20000],storeFingerprintForResuming:false,onProgress:(sent,total)=>onProgress(sent,total),onSuccess:()=>onSuccess(),onError:()=>onError('上傳中斷，請重試。')});
  return {start:()=>upload.start(),pause:()=>upload.abort(false)};
}
