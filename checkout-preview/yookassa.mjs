const API = 'https://api.yookassa.ru/v3/payments';
const PAYMENT_ID = /^[a-zA-Z0-9-]{16,64}$/;
const CHECKOUT_HOSTS = new Set(['yoomoney.ru','yookassa.ru']);
const PROVIDER_ERROR = 'Тестовая ЮKassa не подтвердила запрос. Проверьте настройки тестового магазина.';
const VERIFIED_ERROR = 'ЮKassa не подтвердила тестовый платёж для этого заказа.';

export function confirmationUrl(candidate) {
 if(typeof candidate!=='string' || candidate.length>2048) throw new Error(VERIFIED_ERROR);
 let url;
 try { url=new URL(candidate); } catch { throw new Error(VERIFIED_ERROR); }
 if(url.protocol!=='https:' || !CHECKOUT_HOSTS.has(url.hostname) || url.port || url.username || url.password) {
  throw new Error(VERIFIED_ERROR);
 }
 return url.href;
}

export function createYooKassaTest({ shopId, secret, proofPaymentId, port, request=fetch }) {
 if(!/^\d{1,20}$/.test(shopId??'') || typeof secret!=='string' || !secret.trim() ||
    !PAYMENT_ID.test(proofPaymentId??'') || !Number.isInteger(port) || port<1 || port>65535) {
  throw new Error('Укажите ID, ключ и ID существующего платежа тестового магазина ЮKassa, а также корректный порт.');
 }
 const auth='Basic '+Buffer.from(shopId+':'+secret).toString('base64');
 const valueFor=cents=> (cents/100).toFixed(2);
 async function call(path, body, key) {
  const opts={method:body?'POST':'GET',headers:{Authorization:auth,Accept:'application/json'},
   redirect:'error',signal:AbortSignal.timeout(8000)};
  if(body){
   opts.headers['Content-Type']='application/json';
   opts.headers['Idempotence-Key']=key;
   opts.body=JSON.stringify(body);
  }
  try {
   const res=await request(API+path,opts);
   if(!res.ok)throw new Error('provider');
   return await res.json();
  } catch { throw new Error(PROVIDER_ERROR); } // Never send the provider response or credentials to the browser.
 }
 const ownTest=p=>p?.test===true && p?.recipient?.account_id===shopId;
 async function verifyShop(){
  const proof=await call('/'+proofPaymentId);
  if(proof?.id!==proofPaymentId || !ownTest(proof)) throw new Error('Не удалось подтвердить тестовый магазин. Платёж в ЮKassa не создавался.');
 }
 function normalize(payment, order, expectedId) {
  if(!ownTest(payment) || !PAYMENT_ID.test(payment?.id??'') || (expectedId && payment.id!==expectedId) ||
      payment.metadata?.order_id!==order.id || payment.amount?.currency!=='RUB' ||
      payment.amount?.value!==valueFor(order.quote.total)) {
   throw new Error(VERIFIED_ERROR);
  }
  if(payment.status==='succeeded' && payment.paid===true) return {id:payment.id,status:'yoo_test_paid',url:null};
  if(payment.status==='canceled')return {id:payment.id,status:'yoo_test_cancelled',url:null};
  if(payment.status==='pending' && payment.paid===false) {
   return {id:payment.id,status:'yoo_test_pending',url:payment.confirmation?.confirmation_url
    ?confirmationUrl(payment.confirmation.confirmation_url):null};
  }
  if(payment.status==='waiting_for_capture')return {id:payment.id,status:'yoo_test_pending',url:null};
  throw new Error(VERIFIED_ERROR);
 }
 return {
  verifyShop,
  async start(order){
   if(!Number.isSafeInteger(order.quote.total) || order.quote.total<1) throw new Error('Нулевая сумма не требует платежа.');
   await verifyShop();
   const payload={ amount:{value:valueFor(order.quote.total),currency:'RUB'},capture:true,
     confirmation:{type:'redirect',return_url:'http://127.0.0.1:'+port+'/checkout?order='+encodeURIComponent(order.id)},
     description:'Тестовый заказ «Фруктовая лавка»',metadata:{order_id:order.id} };
   return normalize(await call('',payload,order.id),order);
  },
  async status(order,paymentId){
   if(!PAYMENT_ID.test(paymentId))throw new Error(VERIFIED_ERROR);
   return normalize(await call('/'+paymentId),order,paymentId);
  }
 };
}
