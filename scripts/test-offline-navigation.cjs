/* Synthetic no-JavaScript mobile navigation. External requests always blocked. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:18323/';
const origin = new URL(base).origin;
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const width of [320, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 720 }, javaScriptEnabled: false, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await page.route('**/*', r => new URL(r.request().url()).origin === origin && r.request().method() === 'GET' ? r.continue() : r.abort());
      await page.goto(base);
      const visit = page.locator('#mobileMenu a[href="#visit"]');
      assert.equal(await visit.isVisible(), true, 'no-JS mobile navigation must expose native section links');
      assert.equal(await page.locator('#burgerBtn').isVisible(), false, 'a no-JS page must not expose a dead menu control');
      assert.equal(await page.locator('#noScriptNotice').isVisible(), true, 'no-JS cart and catalogue limitations must be explicit');
      await visit.press('Enter');
      assert.equal(new URL(page.url()).hash, '#visit');
      const bounds = await page.locator('#visit').boundingBox();
      assert(bounds && bounds.y < 720 && bounds.y + bounds.height > 0);
      await page.close();
    }
    console.log('No-JavaScript mobile fallback passed at 320 and 390 px');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });