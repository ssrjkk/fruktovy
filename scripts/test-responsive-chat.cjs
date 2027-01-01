/* Offline responsive chat launcher, actual pointer hit testing and focus controls. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:18323/');
assert.ok(base.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const within = (page, selector) => page.locator(selector);

async function localPage(browser, width, javaScriptEnabled = true, coarse = false) {
  const page = await browser.newPage({ viewport: { width, height: 720 }, reducedMotion: 'reduce', serviceWorkers: 'block', javaScriptEnabled, hasTouch: coarse });
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base.origin &&
    route.request().method() === 'GET' ? route.continue() : route.abort());
  await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  return page;
}

async function pointer(browser, width, id = 'apple') {
  const page = await localPage(browser, width);
  try {
    await within(page, `#catalogMount button[data-add="${id}"]`).click();
    const plus = within(page, `#catalogMount button[data-inc="${id}"]`);
    // Scroll a real quantity button into the old fixed launcher's vertical
    // band. At 320px its pointer is intercepted by the Help button on baseline.
    await plus.evaluate(el => {
      const r = el.getBoundingClientRect();
      window.scrollBy(0, r.top + r.height / 2 - (innerHeight - 43));
    });
    const pos = await plus.boundingBox();
    assert.ok(pos && pos.y + pos.height/2 > 0 && pos.y + pos.height/2 < 720);
    const point = { x: pos.x + pos.width / 2, y: pos.y + pos.height / 2 };
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return el?.closest('button')?.getAttribute('data-inc') ?? el?.closest('button')?.id ?? el?.tagName;
    }, point);
    assert.equal(hit, id, 'quantity button must receive the pointer instead of the chat launcher');
    await page.mouse.click(point.x, point.y);
    assert.equal(await within(page, `#catalogMount input[data-qty-input="${id}"]`).inputValue(), '2');
    assert.ok(!await within(page, '#storeChatWidget').isVisible());
    assert.ok(await within(page, '#toggleChatBtn').evaluate(el => !!el.closest('.site-header')), 'Help is in the persistent header at all widths');
    assert.ok(await within(page, '#toggleChatBtn').evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.closest('.site-header').getBoundingClientRect().top <= 1
        && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === el;
    }), 'Help remains reachable while scrolling the catalogue');
    assert.ok(!await within(page, '.floating-hub').isVisible(), 'no fixed contact dock may obscure catalogue controls');
    await page.evaluate(() => scrollTo(0, document.scrollingElement.scrollHeight));
    await page.waitForFunction(() => {
      const footer = document.querySelector('footer')?.getBoundingClientRect();
      return footer && footer.bottom <= innerHeight + 1 && footer.bottom > 0;
    });
  } finally { await page.close(); }
}

async function mobileChat(browser, width) {
  const page = await localPage(browser, width);
  try {
    // A non-empty basket makes the header total/quantity labels take space.
    await page.evaluate(() => {
      const fixture = Object.fromEntries([...document.querySelectorAll('#catalogMount article[data-product-id]')].map(card => [card.dataset.productId, 20]));
      localStorage.setItem('fd.cart.v12', JSON.stringify(fixture));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    const menu = within(page, '#burgerBtn'), help = within(page, '#toggleChatBtn'), visit = within(page, '#openChatFromVisit');
    const widget = within(page, '#storeChatWidget'), close = within(page, '#closeChatBtn');
    assert.ok(await help.isVisible(), 'mobile Help is visible with the menu closed');
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    assert.equal((await help.textContent()).trim(), 'Помощь');
    const headerControls = await page.evaluate(() => {
      const header = document.querySelector('.header-inner');
      const nodes = [document.querySelector('.brand-link'), ...document.querySelectorAll('.header-actions > *')];
      const rects = nodes.filter(node => node.getClientRects().length).map(node => {
        const r = node.getBoundingClientRect();
        return { id: node.id, left: r.left, right: r.right, width: r.width, height: r.height };
      });
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('.brand-name'));
      const glyphs = [...range.getClientRects()].map(r => r.right);
      return { rects, glyphs, headerScroll: header.scrollWidth, headerClient: header.clientWidth };
    });
    const { rects, glyphs, headerScroll, headerClient } = headerControls;
    assert.ok(rects.every(rect => rect.left >= 0 && rect.right <= width + 1));
    assert.ok(rects.filter(rect => ['openCartBtn', 'toggleChatBtn', 'burgerBtn'].includes(rect.id))
      .every(rect => rect.width >= 44 && rect.height >= 44));
    assert.ok(rects.every((rect, i) => i === 0 || rects[i - 1].right <= rect.left + 1), 'header actions remain distinct');
    assert.ok(glyphs.every(right => right <= rects[1].left + 1), 'brand text must not overlap the actions');
    assert.equal(headerScroll, headerClient, 'header must not overflow horizontally');
    await page.evaluate(() => scrollTo(0, 400));
    await page.waitForFunction(() => scrollY > 250);
    assert.ok(await help.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === el;
    }), 'direct Help stays reachable after scrolling');
    await help.press('Enter');
    assert.ok(await widget.isVisible());
    await close.press('Escape');
    assert.ok(await help.evaluate(el => document.activeElement === el));
    await menu.press('Enter');
    assert.ok(await help.isVisible());
    await help.press('Enter');
    assert.equal(await menu.getAttribute('aria-expanded'), 'false', 'opening Help should collapse the mobile menu');
    assert.equal(await help.getAttribute('aria-expanded'), 'true');
    assert.equal(await visit.getAttribute('aria-expanded'), 'true');
    assert.ok(await widget.isVisible());
    assert.ok(await close.evaluate(el => document.activeElement === el), 'focus goes to a visible chat control');
    const box = await widget.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= 721);
    const input = within(page, '#chatInput');
    await input.focus();
    await input.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
    assert.ok(await widget.isVisible(), 'IME composition Escape does not close chat');
    await close.press('Escape');
    assert.ok(!await widget.isVisible());
    assert.ok(await help.evaluate(el => document.activeElement === el), 'return focus to direct Help trigger');
    assert.equal(await help.getAttribute('aria-expanded'), 'false');
    await visit.press('Enter');
    assert.ok(await widget.isVisible());
    await close.click();
    assert.ok(!await widget.isVisible());
    assert.ok(await visit.evaluate(el => document.activeElement === el), 'return focus to the visit opener');
    assert.equal(await visit.getAttribute('aria-expanded'), 'false');
    await menu.press('Enter');
    await page.locator('#mobileMenu a[href="#catalog"]').click();
    await page.waitForFunction(() => location.hash === '#catalog');
    assert.ok(await page.evaluate(() => document.getElementById('catalog').getBoundingClientRect().top >= document.querySelector('.site-header').getBoundingClientRect().bottom - 2), 'mobile header must not cover anchor target');
  } finally { await page.close(); }
}

async function desktopAndModal(browser) {
  const page = await localPage(browser, 1440);
  try {
    const toggle = within(page, '#toggleChatBtn'), widget = within(page, '#storeChatWidget');
    const close = within(page, '#closeChatBtn'), cart = within(page, '#openCartBtn');
    assert.ok(await toggle.isVisible());
    await toggle.press('Enter');
    assert.ok(await widget.isVisible());
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(await close.evaluate(el => document.activeElement === el));
    await cart.click();
    assert.ok(await within(page, '#cartDialog').isVisible());
    assert.ok(await within(page, '#cartDialog').evaluate(el => el.matches(':modal')));
    await within(page, '#closeCartBtn').press('Escape');
    assert.ok(!await within(page, '#cartDialog').isVisible());
    assert.ok(await widget.isVisible(), 'closing the native cart modal should not close the chat');
    await toggle.click();
    assert.ok(!await widget.isVisible());
    assert.ok(await toggle.evaluate(el => document.activeElement === el));
    await toggle.click();
    await page.setViewportSize({ width: 768, height: 720 });
    await close.press('Escape');
    assert.ok(!await widget.isVisible());
    assert.ok(await toggle.evaluate(el => document.activeElement === el), 'resize preserves the same accessible launcher');
    await within(page, '#toggleChatBtn').press('Enter');
    await page.setViewportSize({ width: 1024, height: 720 });
    await close.press('Escape');
    assert.ok(await toggle.evaluate(el => document.activeElement === el), 'reverse resize preserves the same accessible launcher');
  } finally { await page.close(); }
}

async function desktopHeader(browser, width, coarse = false) {
  const page = await localPage(browser, width, true, coarse);
  try {
    await page.evaluate(() => {
      const fixture = Object.fromEntries([...document.querySelectorAll('#catalogMount article[data-product-id]')].map(card => [card.dataset.productId, 30]));
      localStorage.setItem('fd.cart.v12', JSON.stringify(fixture));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => {
      const header = document.querySelector('.header-inner'), nav = document.querySelector('.main-nav');
      const nodes = [document.querySelector('.brand-link'), nav, ...document.querySelectorAll('.header-actions > *')];
      const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const visible = nodes.filter(node => node.getClientRects().length).map(rect);
      const glyphs = node => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()].map(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })); };
      return { header: rect(header), visible, links: [...nav.querySelectorAll('a')].map(rect), brand: glyphs(document.querySelector('.brand-name')), scroll: header.scrollWidth, client: header.clientWidth };
    });
    assert.equal(layout.scroll, layout.client, 'desktop header must fit');
    assert.ok(layout.visible.every(r => r.left >= 0 && r.right <= width + 1));
    const intersects = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
    assert.ok(layout.visible.every((r, i) => layout.visible.slice(0, i).every(other => !intersects(r, other))), 'desktop header groups must not overlap');
    assert.ok(layout.links.every(r => r.top >= layout.header.top-1 && r.bottom <= layout.header.bottom+1), 'wrapped nav stays in the sticky header');
    assert.ok(layout.brand.every(r => r.right <= layout.visible[2].left + 1), 'brand remains legible');
    assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), coarse);
    await page.evaluate(() => scrollTo(0, 400));
    await page.waitForFunction(() => scrollY > 250);
    const linksHit = await page.evaluate(() => [...document.querySelectorAll('.main-nav a')].every(link => {
      const r = link.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a') === link;
    }));
    assert.ok(linksHit, 'every desktop navigation link retains a genuine pointer target when the header is sticky');
    await page.locator('.main-nav a[href="#catalog"]').click();
    await page.waitForFunction(() => location.hash === '#catalog');
    const exposed = await page.evaluate(() => document.getElementById('catalog').getBoundingClientRect().top >= document.querySelector('.site-header').getBoundingClientRect().bottom - 2);
    assert.ok(exposed, 'sticky header must not cover the native navigation target');
    assert.ok(await within(page, '#toggleChatBtn').isVisible());
    assert.ok(await page.locator('#visit a[href^="https://t.me/"]').first().isVisible(), 'direct contact remains reachable');
  } finally { await page.close(); }
}

async function noJs(browser, width) {
  const page = await localPage(browser, width, false);
  try {
    assert.ok(!await within(page, '#toggleChatBtn').isVisible());
    assert.ok(!await within(page, '#openChatFromVisit').isVisible());
    assert.ok(await page.locator('#visit a[href^="https://t.me/"]').first().isVisible(), 'ordinary contact link remains');
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const errors = [];
  try {
    const checks = [
      ['320 pointer', () => pointer(browser, 320)], ['390 pointer', () => pointer(browser, 390)],
      ['560 pointer', () => pointer(browser, 560)], ['561 pear pointer', () => pointer(browser, 561, 'pear')],
      ['768 pear pointer', () => pointer(browser, 768, 'pear')], ['900 rightmost pointer', () => pointer(browser, 900, 'banana')],
      ['1023 rightmost pointer', () => pointer(browser, 1023, 'banana')], ['1024 rightmost pointer', () => pointer(browser, 1024, 'banana')],
      ['1152 rightmost pointer', () => pointer(browser, 1152, 'banana')], ['1280 rightmost pointer', () => pointer(browser, 1280, 'orange')],
      ['1440 rightmost pointer', () => pointer(browser, 1440, 'orange')],
      ...[1024, 1100, 1141, 1152, 1280, 1440].map(width => [width + ' desktop header', () => desktopHeader(browser, width)]),
      ...[1141, 1152, 1176, 1200, 1230, 1260, 1261, 1280].map(width => [width + ' coarse desktop header', () => desktopHeader(browser, width, true)]),
      ...[320, 390, 560, 561, 768, 900, 1023].map(width => [width + ' mobile keyboard/layout', () => mobileChat(browser, width)]),
      ['desktop/modal/resize', () => desktopAndModal(browser)], ['320 no-JS contact', () => noJs(browser, 320)],
      ['768 no-JS contact', () => noJs(browser, 768)],
    ];
    for (const [label, check] of checks) {
      try { await check(); console.log('PASS ' + label); }
      catch (e) { errors.push(label + ': ' + e.message); }
    }
  } finally { await browser.close(); }
  assert.deepEqual(errors, []);
})().catch(err => { console.error(err); process.exitCode = 1; });
