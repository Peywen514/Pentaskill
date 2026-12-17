export function mountPurchaseActions(page, courseId, getStatus) {
  if (!page) return;
  const actions = document.createElement('div');
  actions.className = 'purchase-actions';
  const cart = document.createElement('button');
  cart.type = 'button'; cart.className = 'button button-outline';
  cart.dataset.action = 'add-cart'; cart.dataset.id = courseId; cart.textContent = '加入購物車';
  const checkout = document.createElement('button');
  checkout.type = 'button'; checkout.className = 'button';
  checkout.dataset.action = 'stage-checkout'; checkout.dataset.id = courseId; checkout.textContent = '直接結帳';
  let available = false;
  const update = () => {
    const coaching = page.querySelector('input[name="plan"]:checked')?.value === 'coaching';
    checkout.disabled = !available || coaching;
    checkout.title = coaching ? '陪跑方案目前尚未開放測試付款' : !available ? '測試付款目前未開放' : '';
  };
  page.querySelectorAll('input[name="plan"]').forEach(input => input.addEventListener('change', update));
  update(); actions.append(cart, checkout); page.append(actions);
  Promise.resolve().then(getStatus).then(status => {
    if (!page.isConnected) return;
    available = status?.stageAvailable === true;
    update();
  }).catch(() => {});
}
