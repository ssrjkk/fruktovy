/* Check ordinary offline favourite edits from two catalogue tabs. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:18323/');
assert.ok(base.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(base.hostname));
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
    const left = await context.newPage(), right = await context.newPage();
    // A suspended/background tab may not have consumed the storage event yet.
    await right.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
    await left.goto(base.href, {waitUntil:'domcontentloaded'});
    await right.goto(base.href, {waitUntil:'domcontentloaded'});
    const fav = (page, id) => page.locator('#catalogMount [data-fav="' + id + '"]').first();
    const ids = page => page.evaluate(() => JSON.parse(localStorage.getItem('fd.favs.v12') || '[]').sort());
    await fav(left, 'apple').click();
    assert.deepEqual(await ids(left), ['apple']);
    await right.waitForFunction(() => JSON.parse(localStorage.getItem('fd.favs.v12') || '[]').includes('apple'));
    await fav(right, 'pear').click();
    assert.deepEqual(await ids(right), ['apple','pear'], 'adding an item must not remove an unrelated favourite');
    await left.waitForFunction(() => document.querySelector('#catalogMount [data-fav="pear"]').getAttribute('aria-pressed') === 'true');
    await fav(left, 'apple').click();
    assert.deepEqual(await ids(left), ['pear']);
    await right.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'fd.favs.v12' && window.rejectFavouriteWrites) throw new DOMException('synthetic quota refusal', 'QuotaExceededError');
        return write.call(this, key, value);
      };
      window.rejectFavouriteWrites = true;
    });
    await fav(right, 'banana').click();
    assert.equal(await fav(right, 'banana').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await ids(right), ['pear']);
    await fav(left, 'apple').click();
    await right.waitForFunction(() => JSON.parse(localStorage.getItem('fd.favs.v12')).includes('apple'));
    await right.evaluate(() => { window.rejectFavouriteWrites = false; });
    await fav(right, 'pear').click();
    assert.deepEqual(await ids(right), ['apple','banana'], 'recovering storage preserves remote and in-memory selections');
    console.log('Stale-tab edits, button sync, and recovery of unsaved favourites passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
