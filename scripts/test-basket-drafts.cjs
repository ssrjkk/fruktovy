/* Offline UI regression: copying a basket must retain earlier drafts from other tabs. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = 'http://127.0.0.1/';
const html = readFileSync(resolve(__dirname, '../index.html'));
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => route.request().url() === base && route.request().method() === 'GET'
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort());
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } });
    });
    const left = await context.newPage();
    await left.goto(base);
    await left.locator('#catalogMount [data-add="apple"]').first().click();
    const right = await context.newPage();
    // A suspended tab cannot rely on another tab's storage event before a click.
    await right.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
    await right.goto(base);
    const copy = async (page, delivery) => {
      if (!await page.locator('#cartDialog').evaluate(el => el.open)) await page.locator('#openCartBtn').click();
      await page.locator('[data-delivery="' + delivery + '"]').click();
      await page.locator('#copyOrderTextBtn').click();
      await page.waitForFunction(() => document.querySelector('#cartOrderStatus').textContent.startsWith('Текст скопирован.'));
    };
    const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('fd.orders.v12') || '[]')
      .map(row => [row.delivery, row.rawCart]));
    await copy(left, 'pickup');
    assert.deepEqual(await saved(left), [['pickup', {apple: 1}]]);
    await copy(right, 'courier');
    assert.deepEqual(await saved(right), [['courier', {apple: 1}], ['pickup', {apple: 1}]],
      'saving the courier draft in another tab lost the original pickup draft');
    await copy(left, 'pickup');
    assert.deepEqual(await saved(left), [['pickup', {apple: 1}], ['courier', {apple: 1}]],
      'the same delivery and basket must update rather than duplicate a draft');
    await right.locator('#cartItems [data-inc="apple"]').click();
    await left.waitForFunction(() => document.querySelector('#catalogMount [data-qty-input="apple"]')?.value === '2');
    await Promise.all([copy(left, 'courier'), copy(right, 'pickup')]);
    const ids = rows => rows.map(([delivery, cart]) => delivery + ':' + cart.apple).sort();
    assert.deepEqual(ids(await saved(left)), ['courier:1', 'courier:2', 'pickup:1', 'pickup:2']);

    // A failed history write is memory-only. The next save merges this unsaved
    // draft, not the entire stale snapshot, with the changed durable history.
    await right.locator('#cartItems [data-inc="apple"]').click();
    await left.waitForFunction(() => document.querySelector('#catalogMount [data-qty-input="apple"]')?.value === '3');
    await left.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'fd.orders.v12' && window.denyDraftWrite) throw new DOMException('simulated quota', 'QuotaExceededError');
        return write.call(this, key, value);
      };
      window.denyDraftWrite = true;
    });
    await copy(left, 'courier');
    assert.equal((await saved(left)).length, 4);
    await copy(right, 'pickup');
    await left.evaluate(() => { window.denyDraftWrite = false; });
    await copy(left, 'pickup');
    assert.deepEqual(ids(await saved(left)), ['courier:1', 'courier:2', 'courier:3', 'pickup:1', 'pickup:2', 'pickup:3']);
    await right.locator('#closeCartBtn').click();
    await right.locator('#openOrdersBtn').click();
    assert.equal(await right.locator('#ordersList .order-card').count(), 6, 'opening history refreshes a suspended tab');
    await right.locator('#closeOrdersBtn').click();
    for (const raw of ['{}', '', '{']) {
      await right.evaluate(value => localStorage.setItem('fd.orders.v12', value), raw);
      await copy(right, 'pickup');
      assert.equal(await right.evaluate(() => localStorage.getItem('fd.orders.v12')), raw,
        'a failed history read must never overwrite the original bytes');
    }
    await right.evaluate(() => localStorage.removeItem('fd.orders.v12'));
    await copy(right, 'courier');
    assert.deepEqual(ids(await saved(right)), ['courier:3', 'pickup:3'],
      'after removing damaged data only local pending copies are restored');
    console.log('Saved drafts: stale-tab merge, deduplication, simultaneous copies, quota recovery and visible history passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
