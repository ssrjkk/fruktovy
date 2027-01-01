/* Local catalogue quantity edits while another tab updates the basket. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:18323/');
assert.ok(base.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const key = 'fd.cart.v12';
const read = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), key);
const input = page => page.locator('#catalogMount input[data-qty-input="apple"]').first();
const card = (page, action, id) => page.locator('#catalogMount button[data-' + action + '="' + id + '"]').first();

async function check(browser, delayed, scenario) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await ctx.route('**/*', route => new URL(route.request().url()).origin === base.origin &&
      route.request().method() === 'GET' ? route.continue() : route.abort());
    const peer = await ctx.newPage(), viewer = await ctx.newPage();
    viewer.setDefaultTimeout(8000); peer.setDefaultTimeout(8000);
    await peer.goto(base.href, { waitUntil: 'domcontentloaded' });
    await card(peer, 'add', 'apple').click();
    if (delayed) await viewer.addInitScript(() => window.addEventListener('storage', e =>
      e.stopImmediatePropagation(), true));
    await viewer.goto(base.href, { waitUntil: 'domcontentloaded' });
    await input(viewer).fill('4');
    assert.equal(await input(viewer).evaluate(el => document.activeElement === el), true);
    assert.deepEqual(await read(peer), { apple: 1 }, 'typed draft is not yet committed');
    const changed = scenario === 'change', removed = scenario === 'remove';
    if (changed) {
      await card(peer, 'inc', 'apple').click();
    } else if (removed) await card(peer, 'dec', 'apple').click();
    else await card(peer, 'add', 'pear').click();

    if (!delayed) {
      if (removed) await card(viewer, 'add', 'apple').waitFor();
      else if (changed) {
        await viewer.waitForFunction(() => document.querySelector('#catalogMount input[data-qty-input="apple"]')?.value !== '4');
        assert.equal(await input(viewer).inputValue(), '2', 'show the new peer quantity');
      }
      else await card(viewer, 'inc', 'pear').waitFor();
      if (scenario === 'unrelated') {
        assert.equal(await input(viewer).inputValue(), '4', 'unrelated updates must not discard the typed quantity');
        assert.equal(await input(viewer).evaluate(el => document.activeElement === el), true, 'unrelated updates must not drop keyboard focus');
      }
      if (changed) assert.equal(await input(viewer).evaluate(el => document.activeElement === el), true, 'same-item conflict must retain the quantity focus');
      if (removed) assert.equal(await card(viewer, 'add', 'apple').evaluate(el => document.activeElement === el), true, 'removal returns focus to the add control');
    }
    await viewer.keyboard.press('Tab');
    if (scenario === 'unrelated') {
      assert.deepEqual(await read(peer), { apple: 4, pear: 1 }, 'both independent edits must survive');
      assert.equal(await input(viewer).inputValue(), '4');
    } else {
      assert.deepEqual(await read(peer), removed ? {} : { apple: 2 }, 'stale quantity must not overwrite peer change or resurrect removal');
      if (changed) assert.equal(await input(viewer).inputValue(), '2');
    }
  } finally { await ctx.close(); }
}

async function checkMatchingRevision(browser) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await ctx.route('**/*', route => new URL(route.request().url()).origin === base.origin &&
      route.request().method() === 'GET' ? route.continue() : route.abort());
    const page = await ctx.newPage();
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    await card(page, 'add', 'apple').click();
    // Simulate the concurrent revision becoming visible between the initial
    // click's preflight and its second (pre-persist) read. It happens to
    // contain the exact same quantity the local operation just computed.
    await page.evaluate(k => {
      const read = Storage.prototype.getItem, write = Storage.prototype.setItem;
      let reads = 0;
      Storage.prototype.getItem = function(name) {
        if (name === k && this === localStorage && ++reads === 2) {
          write.call(this, k, JSON.stringify({ apple: 2, pear: 1 }));
        }
        return read.call(this, name);
      };
    }, key);
    await card(page, 'inc', 'apple').click();
    assert.deepEqual(await read(page), { apple: 2, pear: 1 }, 'do not overwrite the concurrent revision');
    assert.equal(await input(page).inputValue(), '2', 'show the new saved quantity even when the candidate computed the same value');
    assert.ok(await card(page, 'inc', 'pear').isVisible());
  } finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const errors = [];
  try {
    try { await checkMatchingRevision(browser); console.log('PASS matching quantity at commit read'); }
    catch (e) { errors.push('matching quantity at commit read: ' + e.message); }
    for (const delayed of [false, true]) for (const scenario of ['unrelated', 'change', 'remove']) {
      const label = (delayed ? 'delayed' : 'delivered') + ' event / ' + scenario;
      try { await check(browser, delayed, scenario); console.log('PASS ' + label); }
      catch (e) { errors.push(label + ': ' + e.message); }
    }
  } finally { await browser.close(); }
  assert.deepEqual(errors, []);
})().catch(err => { console.error(err); process.exitCode = 1; });
