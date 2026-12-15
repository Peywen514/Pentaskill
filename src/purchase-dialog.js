// The caller performs checkout only after this resolves true.
export function confirmPurchase({title,amount}) {
  const dialog=document.createElement('dialog');
  dialog.className='purchase-confirm';dialog.setAttribute('aria-labelledby','purchase-confirm-title');dialog.setAttribute('aria-describedby','purchase-confirm-description');
  dialog.innerHTML='<h2 id="purchase-confirm-title">確定要購買課程嗎？</h2><p id="purchase-confirm-description"></p><div class="purchase-confirm-actions"><button type="button" class="button button-outline" data-choice="cancel">取消</button><button type="button" class="button" data-choice="confirm">確定</button></div>';
  dialog.querySelector('p').textContent=`課程：${title} · ${amount}。確認後將前往綠界測試付款頁面，不會進行正式收款。`;
  document.body.append(dialog);
  const previous=document.activeElement;
  return new Promise(resolve=>{
    let closing=false;
    function finish(confirmed){
      if(closing)return;closing=true;dialog.classList.remove('open');
      const delay=matchMedia('(prefers-reduced-motion: reduce)').matches?0:350;
      setTimeout(()=>{dialog.close();dialog.remove();if(previous?.isConnected)previous.focus();resolve(confirmed)},delay);
    }
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false)});
    dialog.addEventListener('click',event=>{
      const choice=event.target.closest('[data-choice]');if(choice){finish(choice.dataset.choice==='confirm');return}
      if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)finish(false)}
    });
    dialog.showModal();dialog.querySelector('[data-choice="cancel"]').focus();requestAnimationFrame(()=>{if(!closing)dialog.classList.add('open')});
  });
}
