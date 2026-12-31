/* Local synthetic checkout only. Serve the repository on loopback first. */
const assert = require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.BASE_URL || 'http://127.0.0.1:18323/';
const origin=new URL(base).origin;
const button=(root,name)=>root.getByRole('button',{name,exact:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
 try{
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin&&r.request().method()==='GET'?r.continue():r.abort());
  const blocker=await context.newPage(), buyer=await context.newPage();
  await blocker.goto(base);
  await buyer.goto(base);
  await buyer.locator('#searchInput').fill('яблоки');
  const apple=buyer.locator('#catalogMount .product-card').filter({has:buyer.getByRole('heading',{name:'Яблоки',exact:true})});
  await button(apple,'+ В пакет').click();
  await button(buyer,'Открыть корзину').click();
  await button(buyer.locator('#cartDialog'),'Проверить корзину в демо').click();
  const demo=buyer.locator('#demoShopDialog');
  const pickup=demo.locator('input[value="pickup"]'), courier=demo.locator('input[value="courier"]');
  await pickup.check();
  assert.match(await demo.locator('.demo-shop-total strong').innerText(), /240/);
  // Represent another local tab holding the same short write lock.
  await blocker.evaluate(()=>new Promise(acquired=>{
    navigator.locks.request('fd.demoCheckout.v1',()=>new Promise(release=>{
      window.releaseDemoLock=release;acquired();
    }));
  }));
  try {
   await button(demo,'Оформить тестовый заказ').click();
   // If the UI permits edits while the write is queued, the submitted order
   // must still use its click-time delivery and corresponding total.
   assert.equal(await courier.isEnabled(),false,'delivery cannot be edited while the order is queued');
   assert.equal(await demo.locator('#demoShopPanel').getAttribute('aria-busy'),'true');
   assert.equal(await demo.locator('#demoSellerBtn').isEnabled(),false);
   assert.equal(await button(demo,'Оформить тестовый заказ').isEnabled(),false);
   await button(demo,'Закрыть демо').click();
   await button(buyer,'Пройти демо-покупку').click();
   assert(await pickup.isChecked(),'reopening preserves the pending checkout');
   assert.equal(await courier.isEnabled(),false);
  } finally { await blocker.evaluate(()=>window.releaseDemoLock()); }
  await demo.locator('h3').filter({hasText:/DEMO-[0-9A-F]{8}/}).waitFor();
  assert.equal(await demo.locator('#demoShopPanel').getAttribute('aria-busy'),'false');
  assert(await demo.locator('#demoSellerBtn').isEnabled());
  const saved=await buyer.evaluate(()=>JSON.parse(localStorage.getItem('fd.demoCheckout.v1')));
  assert.equal(saved.length,1);
  assert.equal(saved[0].delivery,'pickup','queued order keeps the confirmed delivery method');
  assert.equal(saved[0].total,240,'queued order keeps the matching total');
  assert.equal(saved[0].paid,false,'no payment happens on order creation');
  console.log('Queued synthetic checkout snapshot passed');

  // A failed local lock request must leave the checkout usable, without
  // manufacturing an order or holding the form in an indefinite busy state.
  const refused=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  await refused.route('**/*',r=>new URL(r.request().url()).origin===origin&&r.request().method()==='GET'?r.continue():r.abort());
  await refused.addInitScript(()=>Object.defineProperty(navigator,'locks',{
    value:{request:()=>Promise.reject(new Error('synthetic lock failure'))}
  }));
  const retry=await refused.newPage();
  await retry.goto(base);
  await button(retry,'Пройти демо-покупку').click();
  const retryDemo=retry.locator('#demoShopDialog');
  await button(retryDemo,'Оформить тестовый заказ').click();
  await retryDemo.getByRole('status').filter({hasText:'Не удалось обновить тестовый заказ'}).waitFor();
  assert.equal(await retryDemo.locator('#demoShopPanel').getAttribute('aria-busy'),'false');
  assert(await button(retryDemo,'Оформить тестовый заказ').isEnabled());
  assert.equal(await retry.evaluate(()=>localStorage.getItem('fd.demoCheckout.v1')),null);
  console.log('Failed local lock cleanly releases checkout controls');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});