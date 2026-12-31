/* Offline shared-basket history navigation. No checkout or external services. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const base = 'http://127.0.0.1/';
const key = 'fd.cart.v12';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const ctx = await browser.newContext({ viewport: { width: 720, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (url.origin !== new URL(base).origin || route.request().method() !== 'GET' ||
          !file.startsWith(root + path.sep) || !(path.extname(file) in mime)) return route.abort();
      return route.fulfill({ contentType: mime[path.extname(file)], body: readFileSync(file) });
    });
    const page = await ctx.newPage();
    await page.goto(base);
    await page.locator('#catalogMount [data-add="pear"]').first().click();
    const initial = await page.evaluate(key => localStorage.getItem(key), key);
    assert.deepEqual(JSON.parse(initial), { pear: 1 });
    const read = () => page.evaluate(key => localStorage.getItem(key), key);
    const preview = page.locator('#basketPreviewDialog');
    const apply = page.locator('#applyBasketPreviewBtn');
    const items = page.locator('#basketPreviewItems');
    const cancel = page.locator('#cancelBasketPreviewBtn');
    const expectClosed = async () => {
      assert.ok(!(await preview.isVisible()), 'leaving the shared-link history entry must dismiss its pending proposal');
      assert.equal(await read(), initial, 'navigation must never rewrite the original basket');
    };
    // Wait until the real hashchange handler has run even when browser history
    // navigation does not load a new document.
    const navigate = async action => {
      await page.evaluate(() => {
        window.testHashChange = new Promise(resolve =>
          window.addEventListener('hashchange', () => setTimeout(resolve, 0), { once: true }));
      });
      await action();
      await page.evaluate(() => window.testHashChange);
    };
    await navigate(() => page.goto(base + '#cart=apple:1'));
    await preview.waitFor({ state: 'visible' });
    const first = await items.textContent();
    assert.equal(await read(), initial);
    await navigate(() => page.goBack());
    assert.equal(new URL(page.url()).hash, '');
    await expectClosed();
    await navigate(() => page.goForward());
    assert.equal(await items.textContent(), first, 'forward opens the current valid link anew');
    assert.ok(await preview.isVisible());
    await navigate(() => page.goto(base + '#cart=banana:2'));
    assert.notEqual(await items.textContent(), first);
    assert.ok(await preview.isVisible());
    assert.equal(await read(), initial);
    // An invalid or unrelated new fragment cannot retain the old proposal.
    await navigate(() => page.goto(base + '#cart=missing:1'));
    await expectClosed();
    await navigate(() => page.goto(base + '#cart=apple:1'));
    await preview.waitFor({ state: 'visible' });
    await cancel.click();
    assert.equal(new URL(page.url()).hash, '#catalog');
    await expectClosed();
    // A click queued before the hashchange event must also be refused for
    // the obsolete link rather than applying a stale proposal.
    await navigate(() => page.goto(base + '#cart=apple:1'));
    await preview.waitFor({ state: 'visible' });
    await navigate(() => page.evaluate(() => {
      location.hash = '#catalog';
      document.getElementById('applyBasketPreviewBtn').click();
    }));
    await expectClosed();
    // Intentional confirmation of a currently valid link continues to work.
    await navigate(() => page.goto(base + '#cart=banana:2'));
    await preview.waitFor({ state: 'visible' });
    await apply.click();
    assert.deepEqual(JSON.parse(await read()), { banana: 2 });
    assert.ok(!(await preview.isVisible()));
    // A preview opened from the local saved-basket list is not tied to
    // a shared link. It must retain its ordinary cancel/return behavior.
    await page.locator('#closeCartBtn').click();
    await page.evaluate(() => localStorage.setItem('fd.orders.v12', JSON.stringify([
      { date: '01.01 00:00', rawCart: { apple: 1 }, total: 240, delivery: 'pickup' }
    ])));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.locator('#openOrdersBtn').click();
    await page.locator('[data-repeat-order="0"]').click();
    await preview.waitFor({ state: 'visible' });
    await navigate(() => page.goto(base + '#visit'));
    assert.ok(await preview.isVisible(), 'ordinary saved previews are not stale shared-link proposals');
    await cancel.click();
    assert.ok(await page.locator('#ordersDialog').isVisible(), 'cancel returns to saved basket list');
    assert.deepEqual(JSON.parse(await read()), { banana: 2 });
    console.log('Shared basket Back, Forward, valid replacement, invalid fragment, cancel and confirmed import passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
