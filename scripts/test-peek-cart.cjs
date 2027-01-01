/* Quick-view quantity editing across two real tabs; serves local fixture files only. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:18323/');
assert.ok(base.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const key = 'fd.cart.v12';
const read = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), key);
const card = (page, action, id) => page.locator('#catalogMount button[data-' + action + '="' + id + '"]').first();

async function check(browser, delayed, scenario) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await ctx.route('**/*', route => new URL(route.request().url()).origin === base.origin &&
      route.request().method() === 'GET' ? route.continue() : route.abort());
    const peer = await ctx.newPage(), viewer = await ctx.newPage();
    await peer.goto(base.href, { waitUntil: 'domcontentloaded' });
    await card(peer, 'add', 'apple').click();
    if (delayed) await viewer.addInitScript(() => window.addEventListener('storage', e =>
      e.stopImmediatePropagation(), true));
    await viewer.goto(base.href, { waitUntil: 'domcontentloaded' });
    await card(viewer, 'peek', 'apple').click();
    await viewer.locator('#peekIncBtn').click(); // Edit one apple to two.
    const save = viewer.locator('#peekAddBtn'), dialog = viewer.locator('#peekDialog');
    if (scenario === 'unrelated') {
      await card(peer, 'add', 'pear').click();
      if (!delayed) await viewer.waitForFunction(() => !!document.querySelector('#catalogMount [data-inc="pear"]'));
      await save.click();
      assert.deepEqual(await read(peer), { apple: 2, pear: 1 }, 'independent edits can coexist');
      assert.ok(!await dialog.isVisible());
      return;
    }
    const removed = scenario === 'remove';
    if (removed) await card(peer, 'dec', 'apple').click();
    else {
      await card(peer, 'inc', 'apple').click();
      await card(peer, 'inc', 'apple').click();
    }
    if (!delayed) await viewer.waitForFunction(isRemoved => isRemoved ?
      !!document.querySelector('#catalogMount [data-add="apple"]') :
      document.querySelector('#catalogMount [data-qty-input="apple"]')?.value === '3', removed);
    await save.click();
    assert.deepEqual(await read(peer), removed ? {} : { apple: 3 }, 'the older editor must not overwrite the peer');
    assert.ok(await dialog.isVisible(), 'no false success or close on conflict');
    assert.ok(await viewer.locator('#peekCartNotice').isVisible(), 'show conflict inside the modal');
    assert.equal(await viewer.locator('#peekQty').textContent(), removed ? '1' : '3');
    if (removed) {
      await viewer.locator('#closePeekBtn').click();
      assert.deepEqual(await read(peer), {}, 'cancel must not resurrect a removed item');
    } else {
      await viewer.locator('#peekIncBtn').click();
      await save.click();
      assert.deepEqual(await read(peer), { apple: 4 }, 'reviewed retry applies the intended new quantity');
      assert.ok(!await dialog.isVisible());
    }
  } finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const errors = [];
  try {
    for (const delayed of [false, true]) for (const scenario of ['change', 'remove', 'unrelated']) {
      const label = (delayed ? 'delayed' : 'delivered') + ' event / ' + scenario;
      try { await check(browser, delayed, scenario); console.log('PASS ' + label); }
      catch (e) { errors.push(label + ': ' + e.message); }
    }
  } finally { await browser.close(); }
  assert.deepEqual(errors, []);
})().catch(err => { console.error(err); process.exitCode = 1; });
