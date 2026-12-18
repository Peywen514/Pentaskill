// Keep local drafts as a separate, explicit import source before using cloud state.
export async function openCloudCart({request,storage,storageKey,localDrafts}){
  const remote=await request('/api/cart');
  if(!Array.isArray(remote.items))throw new Error('購物車資料格式不正確');
  const backupKey=storageKey+':cart-before-cloud-v1';
  let raw=storage.getItem(backupKey);
  if(raw===null){raw=JSON.stringify(localDrafts);storage.setItem(backupKey,raw)}
  const backup=JSON.parse(raw);
  if(!Array.isArray(backup))throw new Error('本機購物車備份格式不正確');
  return {items:remote.items,backup,backupKey};
}
export async function setCloudCartItem(request,courseId,kind,selected){
  const result=await request('/api/cart',{method:'POST',data:{courseId,kind,selected}});
  if(!Array.isArray(result.items))throw new Error('購物車資料格式不正確');
  return result.items;
}
