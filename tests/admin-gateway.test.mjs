import test from 'node:test';
import assert from 'node:assert/strict';
import { adminGateway } from '../server/admin-gateway.mjs';

const request = () => new Request('https://admin.example.test/api/status');
const env = { ADMIN_ACCESS_AUD: 'expected-audience', ADMIN_EMAIL: 'owner@example.test' };
const context = (email, aud = 'expected-audience') => ({ access: { aud, getIdentity: async () => ({ email }) } });

test('後台拒絕缺少設定或 Cloudflare Access 身分的請求', async () => {
  assert.equal((await adminGateway(request(), {}, {})).status, 403);
  assert.equal((await adminGateway(request(), env, {})).status, 403);
  assert.equal((await adminGateway(request(), env, context('owner@example.test', 'other'))).status, 403);
  assert.equal((await adminGateway(request(), env, context('other@example.test'))).status, 403);
  assert.equal((await adminGateway(request(), env, { access: { aud: 'expected-audience', getIdentity: async () => { throw new Error('failed'); } } })).status, 403);
});

test('後台只接受指定 Access 身分，且未連接資料', async () => {
  const res = await adminGateway(request(), env, context('OWNER@example.test'));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'authenticated', dataConnected: false });
  assert.equal((await adminGateway(new Request('https://admin.example.test/api/members'), env, context('owner@example.test'))).status, 404);
});
