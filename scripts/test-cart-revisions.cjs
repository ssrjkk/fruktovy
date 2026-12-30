/* Local cart race regression. No external requests or real order handoff. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:18323/';
const origin = new URL(base).origin;
const storageKey = 'fd.cart.v12';
const read = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}'), storageKey);
const add = (page, id) => page.locator(`#catalogMount [data-add="${id}"]`).first().click();
async function localContext(browser) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  return ctx;
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const failures = [];
  try {
    const context = await localContext(browser);
    const first = await context.newPage(), second = await context.newPage();
    await second.addInitScript(() => {
      window.addEventListener('storage', event => event.stopImmediatePropagation(), true);
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'fd.cart.v12' && window.failCartWrite) throw new DOMException('synthetic failure', 'QuotaExceededError');
        return write.call(this, key, value);
      };
    });
    await first.goto(base, { waitUntil: 'domcontentloaded' });
    await second.goto(base, { waitUntil: 'domcontentloaded' });
    await add(first, 'apple');
    await add(second, 'pear');
    try {
      assert.equal((await read(first)).apple, 1, 'a stale tab cannot overwrite the first cart addition');
      if (!(await read(first)).pear) await add(second, 'pear'); // retry after a visible stale-cart warning
      assert.deepEqual(await read(first), { apple: 1, pear: 1 });
      await first.waitForFunction(() => document.getElementById('hdrBagCount').textContent === '2');
      await second.evaluate(() => { window.failCartWrite = true; });
      await add(second, 'banana');
      assert.deepEqual(await read(first), { apple: 1, pear: 1 });
      await second.locator('#openCartBtn').click();
      await second.locator('#cartStorageNote').waitFor({ state: 'visible' });
      await second.locator('#closeCartBtn').click();
      await first.evaluate(key => localStorage.setItem(key, JSON.stringify({ apple: 2, pear: 1 })), storageKey);
      await second.evaluate(() => { window.failCartWrite = false; });
      await second.locator('#catalogMount [data-inc="pear"]').first().click();
      assert.deepEqual(await read(first), { apple: 2, pear: 1 }, 'recovery cannot overwrite another tab from memory');
      await add(second, 'banana');
      assert.deepEqual(await read(first), { apple: 2, pear: 1, banana: 1 });
      await second.locator('#openCartBtn').click();
      await second.locator('#cartStorageNote').waitFor({ state: 'hidden' });
      await second.locator('#closeCartBtn').click();
    } catch (error) { failures.push(error.message); }
    await context.close();

    const undoContext = await localContext(browser);
    const buyer = await undoContext.newPage(), other = await undoContext.newPage();
    // Keep the local toast alive while the simulated second tab edits storage.
    await buyer.addInitScript(() => {
      window.addEventListener('storage', event => event.stopImmediatePropagation(), true);
      const timeout = window.setTimeout.bind(window);
      window.setTimeout = (fn, delay, ...args) => timeout(fn, delay === 3400 ? 60000 : delay, ...args);
    });
    await buyer.goto(base, { waitUntil: 'domcontentloaded' });
    await other.goto(base, { waitUntil: 'domcontentloaded' });
    await add(buyer, 'apple');
    await buyer.locator('#openCartBtn').click();
    await buyer.locator('#togglePromoBtn').click();
    await buyer.locator('#promoInput').fill('\u0420\u042b\u041d\u041e\u041a10');
    await buyer.locator('#applyPromoBtn').click();
    assert.equal(await buyer.locator('#sumDiscountRow').isVisible(), true);
    const discountedTotal = await buyer.locator('#sumGrand').textContent();
    await buyer.locator('#clearCartBtn').click();
    assert.equal(await buyer.locator('#promoInput').inputValue(), '', 'clear also removes the visible stale promo');
    await buyer.locator('#closeCartBtn').click();
    let undo = buyer.locator('.toast-undo').last();
    await undo.waitFor({ state: 'visible' });
    await undo.evaluate(button => button.click());
    assert.deepEqual(await read(buyer), { apple: 1 }, 'normal undo restores a cleared cart');
    await buyer.locator('#openCartBtn').click();
    assert.equal(await buyer.locator('#sumDiscountRow').isVisible(), true, 'undo must restore the applied demo discount');
    assert.equal(await buyer.locator('#promoInput').inputValue(), '\u0420\u042b\u041d\u041e\u041a10');
    assert.equal(await buyer.locator('#sumGrand').textContent(), discountedTotal, 'undo restores the reviewed total');
    await buyer.locator('#clearCartBtn').click();
    await buyer.locator('#closeCartBtn').click();
    undo = buyer.locator('.toast-undo').last();
    await undo.waitFor({ state: 'visible' });
    // A second tab makes a synthetic change while the clear-cart undo is pending.
    await other.evaluate(key => localStorage.setItem(key, JSON.stringify({ pear: 1 })), storageKey);
    if (await undo.count()) await undo.evaluate(button => button.click());
    try { assert.deepEqual(await read(buyer), { pear: 1 }, 'stale undo must not erase another tab’s cart'); }
    catch (error) { failures.push(error.message); }
    // A row's undo belongs to a successful removal, not a newer edit.
    await add(buyer, 'apple');
    const decrementApple = buyer.locator('#catalogMount [data-dec="apple"]').first();
    await decrementApple.click();
    await buyer.locator('.toast-undo').last().click();
    assert.equal((await read(buyer)).apple, 1, 'undo restores a removed item if untouched');
    await decrementApple.click();
    const oldItemUndo = buyer.locator('.toast-undo').last();
    await add(buyer, 'apple');
    await buyer.locator('#catalogMount [data-inc="apple"]').first().click();
    if (await oldItemUndo.count()) await oldItemUndo.click();
    try { assert.equal((await read(buyer)).apple, 2, 'stale row undo must not overwrite the new quantity'); }
    catch (error) { failures.push(error.message); }
    // The buyer still sees one pear. Its decrement must be rejected on refresh
    // and must not offer an undo for a removal that never took place.
    await other.evaluate(key => localStorage.setItem(key, JSON.stringify({ apple: 2, pear: 3 })), storageKey);
    await buyer.locator('#catalogMount [data-dec="pear"]').first().click();
    try {
      assert.equal((await read(buyer)).pear, 3);
      assert.equal(await buyer.locator('.toast-undo').count(), 0, 'a rejected removal does not offer undo');
    } catch (error) { failures.push(error.message); }
    await undoContext.close();
  } finally { await browser.close(); }
  assert.deepEqual(failures, []);
  console.log('Cart revision and stale undo regression passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
