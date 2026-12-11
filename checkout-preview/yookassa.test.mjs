import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createYooKassaTest, confirmationUrl } from './yookassa.mjs';
import { createPreview } from './server.mjs';
const shopId='100500', proofPaymentId='00000000-0000-4000-8000-000000000001';
const paymentId='00000000-0000-4000-8000-000000000002';
const config={shopId,secret:'fixture-not-a-secret',proofPaymentId,port:8789};
const order={id:randomUUID(),quote:{total:81700}};
const providerUrl='https://yoomoney.ru/api-pages/v2/payment-confirm/epl?test=fixture';
const ok=obj=>Response.json(obj);
const proof=(testMode=true)=>({id:proofPaymentId,test:testMode,recipient:{account_id:shopId}});
const payment=(o=order, fields={})=>({id:paymentId,test:true,recipient:{account_id:shopId},
  metadata:{order_id:o.id},amount:{value:(o.quote.total/100).toFixed(2),currency:'RUB'},
  status:'pending',paid:false,confirmation:{confirmation_url:providerUrl},...fields});

test('proof must be an existing payment marked test for the configured shop; no POST otherwise',async()=>{
 for(const response of [proof(false),{...proof(),recipient:{account_id:'8765'}}, { ...proof(),id:paymentId },{id:proofPaymentId}]){
  const calls=[];
  const provider=createYooKassaTest({...config,request:async(url,opts)=>{calls.push(opts.method);return ok(response);}});
  await assert.rejects(provider.start(order),/не создавался/);
  assert.deepEqual(calls,['GET']);
 }
});

test('operator preflight is read-only and validates the known payment',async()=>{
 const calls=[];
 const provider=createYooKassaTest({...config,request:async(url,opts)=>{
  calls.push([url,opts.method]);return ok(proof());
 }});
 await provider.verifyShop();
 assert.deepEqual(calls,[['https://api.yookassa.ru/v3/payments/'+proofPaymentId,'GET']]);
});

test('YooKassa receives its documented server request, idempotency and fixed local return',async()=>{
 const calls=[];
 const provider=createYooKassaTest({...config,request:async(url,opts)=>{
  calls.push({url,opts});return ok(opts.method==='POST'?payment():proof());
 }});
 assert.equal((await provider.start(order)).url,providerUrl);
 const {url,opts}=calls[1];const data=JSON.parse(opts.body);
 assert.equal(url,'https://api.yookassa.ru/v3/payments');
 assert.equal(opts.headers['Idempotence-Key'],order.id);
 assert.equal(opts.headers.Authorization,'Basic '+Buffer.from(shopId+':'+config.secret).toString('base64'));
 assert.equal(opts.redirect,'error');
 assert.deepEqual(data.amount,{value:'817.00',currency:'RUB'});
 assert.equal(data.confirmation.return_url,'http://127.0.0.1:8789/checkout?order='+order.id);
 assert.equal(data.metadata.order_id,order.id);
});

test('mismatched transactions do not become paid; confirmation only uses trusted HTTPS hosts',async()=>{
 const fields=[
  {test:false},{amount:{value:'8.17',currency:'RUB'}},{amount:{value:'817.00',currency:'USD'}},
  {metadata:{order_id:randomUUID()}},{status:'succeeded',paid:false},{id:proofPaymentId},{recipient:{account_id:'8000'}}
 ];
 for(const mismatch of fields){
  const provider=createYooKassaTest({...config,request:async()=>ok(payment(order,mismatch))});
  await assert.rejects(provider.status(order,paymentId),/не подтвердила/);
 }
 for(const invalid of ['http://yoomoney.ru/pay','https://example.test/pay','https://yoomoney.ru:444/pay','https://x@yookassa.ru/pay']){
  assert.throws(()=>confirmationUrl(invalid));
 }
});

test('HTTP integration accepts paid or canceled only from provider; retry keeps one payment',async()=>{
 for(const status of ['succeeded','canceled']){
  let initiated=0, paid=false, providerOrder=null;
  const provider=createYooKassaTest({...config,request:async(url,opts)=>{
   if(url.endsWith(proofPaymentId))return ok(proof());
   if(opts.method==='POST'){initiated++;const input=JSON.parse(opts.body);providerOrder={id:input.metadata.order_id,quote:{total:24000}};return ok(payment(providerOrder));}
   return ok(payment(providerOrder,paid?{status,paid:status==='succeeded'}:{}));
  }});
  const server=createPreview(':memory:',provider);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const post=(path,body,key)=>fetch(base+path,{method:'POST',headers:{Origin:base,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)});
  try{
   const data=await (await post('/api/orders',{items:{apple:1},delivery:'pickup'},randomUUID())).json();
   assert.equal(data.status,'yoo_test_ready');assert.equal(initiated,0);
   const path='/api/orders/'+data.id;
   const forged=await post(path+'/simulate',{status:'demo_paid'});assert.equal(forged.status,409);
   const results=await Promise.all([post(path+'/payment',{}),post(path+'/payment',{})]);
   for(const r of results)assert.equal((await r.json()).paymentLink,providerUrl);
   assert.equal(initiated,1);
   paid=true;
   const verified=await (await fetch(base+path)).json();
   assert.equal(verified.status,status==='succeeded'?'yoo_test_paid':'yoo_test_cancelled');
   assert.equal(verified.paymentLink,null);
   assert.equal(initiated,1);
  }finally{server.close();await once(server,'close');}
 }
});
