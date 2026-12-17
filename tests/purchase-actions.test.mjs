import test from 'node:test';
import assert from 'node:assert/strict';
import {mountPurchaseActions} from '../src/purchase-actions.js';

function setup(getStatus) {
  const nodes = [];
  const prior = globalThis.document;
  globalThis.document = {createElement: () => ({dataset: {}, children: [], append(...items) { this.children.push(...items); }})};
  const handlers = [];
  const page = {
    isConnected: true, plan: 'recorded',
    querySelector: () => ({value: page.plan}),
    querySelectorAll: () => [{addEventListener: (_, fn) => handlers.push(fn)}],
    append: node => nodes.push(node)
  };
  try { mountPurchaseActions(page, 'course-1', getStatus); } finally { globalThis.document = prior; }
  return {page, cart: nodes[0].children[0], checkout: nodes[0].children[1], change(plan) { page.plan = plan; handlers[0](); }};
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('付款狀態載入成功前後購物車均可用，僅錄播可測試結帳', async () => {
  let resolveStatus;
  const ui = setup(() => new Promise(resolve => { resolveStatus = resolve; }));
  assert.equal(ui.cart.dataset.action, 'add-cart');
  assert.equal(ui.cart.dataset.id, 'course-1');
  assert.equal(ui.checkout.disabled, true);
  await flush(); resolveStatus({stageAvailable: true}); await flush();
  assert.equal(ui.checkout.disabled, false);
  ui.change('coaching'); assert.equal(ui.checkout.disabled, true);
  ui.change('recorded'); assert.equal(ui.checkout.disabled, false);
});

test('付款狀態失敗或未開放時仍可加入購物車，結帳保持關閉', async () => {
  for (const getStatus of [() => Promise.reject(new Error('offline')), () => ({stageAvailable: false}), () => ({stageAvailable: 'true'})]) {
    const ui = setup(getStatus); await flush();
    assert.equal(ui.cart.disabled, undefined);
    assert.equal(ui.cart.dataset.action, 'add-cart');
    assert.equal(ui.checkout.disabled, true);
    ui.change('coaching'); ui.change('recorded'); assert.equal(ui.checkout.disabled, true);
  }
});
