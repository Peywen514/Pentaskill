// This gateway intentionally has no database or public-site service binding.
// Cloudflare Access must authenticate the request directly before this Worker runs.
const headers = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff'
};
const response = (status, data) => new Response(JSON.stringify(data), { status, headers });

export async function adminGateway(request, env, ctx) {
  if (!env.ADMIN_ACCESS_AUD || !env.ADMIN_EMAIL || !ctx?.access) {
    return response(403, { error: '後台驗證尚未通過' });
  }
  try {
    const audiences = Array.isArray(ctx.access.aud) ? ctx.access.aud : [ctx.access.aud];
    if (!audiences.includes(env.ADMIN_ACCESS_AUD)) return response(403, { error: '後台驗證尚未通過' });
    const identity = await ctx.access.getIdentity();
    const email = typeof identity?.email === 'string' ? identity.email.trim().toLowerCase() : '';
    if (email !== env.ADMIN_EMAIL.trim().toLowerCase()) return response(403, { error: '後台驗證尚未通過' });
  } catch {
    return response(403, { error: '後台驗證尚未通過' });
  }
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname !== '/api/status') return response(404, { error: '找不到此服務' });
  return response(200, { status: 'authenticated', dataConnected: false });
}

export default { fetch: adminGateway };
