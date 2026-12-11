import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPreview, quote } from './server.mjs';
const payload={items:{apple:2,spices:1},delivery:'courier',promo:'РЫНОК10'};

test('server recomputes prices, discounts and delivery in kopecks',()=>{
 const {subtotal,discount,fee,total}=quote(payload);
 assert.deepEqual([subtotal,discount,fee,total],[63000,6300,25000,81700]);
 assert.equal(quote({items:{apple:11},delivery:'courier'}).fee,0);
 assert.equal(quote({items:{apple:11},delivery:'courier',promo:'РЫНОК10'}).fee,25000);
 assert.equal(quote({items:{spices:1},delivery:'courier',promo:'ПРИВЕТ'}).total,25000);
 assert.throws(()=>quote({...payload,total:1}));
 assert.throws(()=>quote({...payload,items:{unknown:1}}));
 assert.throws(()=>quote({...payload,items:{apple:31}}));
});

test('one order per key, terminal states cannot be changed, SQLite survives restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fruit-preview-'));
 let server,base;
 const start=async()=>{server=createPreview(join(dir,'checkout.db'));server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;};
 const stop=async()=>{if(server?.listening){server.close();await once(server,'close');}};
 const post=(url,value,{key,origin=base}={})=>fetch(base+url,{method:'POST',headers:{
  Origin:origin,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(value)});
 try{
  await start();
  const noOrigin=await post('/api/orders',payload,{key:randomUUID(),origin:'http://example.invalid'});
  assert.equal(noOrigin.status,403);
  const key=randomUUID();
  const [a,b]=await Promise.all([post('/api/orders',payload,{key}),post('/api/orders',payload,{key})]);
  assert.equal(a.status,200);assert.equal(b.status,200);
  const order=await a.json();assert.equal((await b.json()).id,order.id);assert.equal(order.status,'awaiting_demo');
  const changed=await post('/api/orders',{...payload,delivery:'pickup'},{key});assert.equal(changed.status,409);
  const path='/api/orders/'+order.id;
  const simulated=await post(path+'/simulate',{status:'demo_paid'});assert.equal((await simulated.json()).status,'demo_paid');
  const flip=await post(path+'/simulate',{status:'demo_cancelled'});assert.equal((await flip.json()).status,'demo_paid');
  const second=await (await post('/api/orders',payload,{key:randomUUID()})).json();
  const canceled=await post('/api/orders/'+second.id+'/simulate',{status:'demo_cancelled'});
  assert.equal((await canceled.json()).status,'demo_cancelled');
  await stop();await start();
  const persisted=await (await fetch(base+path)).json();assert.deepEqual(persisted.quote,order.quote);assert.equal(persisted.status,'demo_paid');
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
