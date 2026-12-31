/* Serve repository on loopback before running the hermetic browser regression. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:18322/';
const origin = new URL(base).origin;
const button = (root, name) => root.getByRole('button', { name, exact: true });
const orders = page => page.evaluate(() => JSON.parse(localStorage.getItem('fd.demoCheckout.v1') || '[]'));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    const fallback = process.env.DEMO_NO_WEB_LOCKS === '1';
    if (fallback) await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await context.route('**/*', route => {
      const request = route.request();
      return new URL(request.url()).origin === origin && request.method() === 'GET'
        ? route.continue() : route.abort();
    });
    const first = await context.newPage(), second = await context.newPage();
    const pages = [first, second];
    for (const page of pages) {
      await page.goto(base);
      await button(page, 'Пройти демо-покупку').click();
      await button(page.locator('#demoShopDialog'), 'Оформить тестовый заказ').waitFor();
    }
    // Both buyer views are already open with the same initially-empty history.
    const create = async page => {
      await button(page.locator('#demoShopDialog'), 'Оформить тестовый заказ').click();
      await page.locator('#demoShopDialog h3').filter({hasText: /DEMO-[0-9A-F]{8}/}).waitFor();
    };
    if (fallback) {
      for (const page of pages) await create(page);
    } else await Promise.all(pages.map(create));
    const ids = await Promise.all(pages.map(async page =>
      (await page.locator('#demoShopDialog h3').innerText()).match(/DEMO-[0-9A-F]{8}/)[0]));
    assert.equal(new Set(ids).size, 2);
    assert.deepEqual(new Set((await orders(second)).map(o => o.id)), new Set(ids),
      'creating an order from a second stale buyer tab must preserve both local demo orders');

    // Each buyer still has a stale version of the other order. Payments are simulated only.
    for (const page of pages) {
      await button(page.locator('#demoShopDialog'), 'Подтвердить тестовую оплату').click();
      await button(page.locator('#demoShopDialog'), 'Открыть панель продавца').waitFor();
    }
    assert.equal((await orders(second)).filter(o => o.paid).length, 2);
    for (const page of pages) {
      await button(page.locator('#demoShopDialog'), 'Открыть панель продавца').click();
      await page.locator('#demoShopDialog .demo-shop-card').filter({hasText: ids[0]}).waitFor();
    }
    for (const page of pages) {
      const card = page.locator('#demoShopDialog .demo-shop-card').filter({hasText: ids[0]});
      await button(card, 'Сменить статус: Собирается').click();
      await button(card, 'Сменить статус: Готов к выдаче').waitFor();
    }
    assert.equal((await orders(second)).find(o => o.id === ids[0]).stage, 1,
      'a stale seller action must not skip a stage or overwrite another order');
    assert.equal((await orders(second)).length, 2);
    console.log('Cross-tab synthetic order creation, payment and stage preservation passed');
    const recovery = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    if (fallback) await recovery.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await recovery.route('**/*', route => new URL(route.request().url()).origin === origin && route.request().method() === 'GET' ? route.continue() : route.abort());
    const temporary = await recovery.newPage(), durable = await recovery.newPage();
    await temporary.addInitScript(() => {
      window.rejectDemoWrite = true;
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'fd.demoCheckout.v1' && window.rejectDemoWrite) throw new DOMException('synthetic failed save', 'QuotaExceededError');
        return write.call(this, key, value);
      };
    });
    for (const page of [temporary, durable]) {
      await page.goto(base);
      await button(page, 'Пройти демо-покупку').click();
    }
    await create(temporary);
    assert.equal((await orders(durable)).length, 0, 'temporary local order is not saved');
    await create(durable);
    const savedBeforeRecovery = await orders(durable);
    assert.equal(savedBeforeRecovery.length, 1);
    await temporary.evaluate(() => { window.rejectDemoWrite = false; });
    await button(temporary.locator('#demoShopDialog'), 'Подтвердить тестовую оплату').click();
    await temporary.waitForFunction(() => document.querySelector('#demoShopDialog [aria-busy]')?.getAttribute('aria-busy') !== 'true');
    assert.deepEqual(await orders(durable), savedBeforeRecovery, 'recovering temporary order history may not erase the durable order');
    assert.match(await temporary.locator('#demoFeedback').textContent(), /\u043d\u0435 \u0437\u0430\u043f\u0438\u0441\u0430\u043d\u044b/, 'recovery explicitly explains that volatile changes were not saved');
    await create(temporary);
    assert.equal((await orders(durable)).length, 2, 'after reviewing recovery, a fresh demo order works');
    await recovery.close();
    console.log('Demo order storage recovery preserves the newer durable history');

  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });