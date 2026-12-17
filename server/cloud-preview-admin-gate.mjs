// Placeholder only. It denies all requests until a separately reviewed admin
// service and a dedicated Cloudflare Access application are configured.
export default {fetch(){return new Response('隔離管理後台尚未開放。',{status:403,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}};
