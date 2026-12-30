/* With the storefront running via python -m http.server:
 * BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=/usr/bin/chromium node scripts/test-shop-demo.cjs
 * Requires Playwright (with Chromium installed if CHROMIUM_PATH is omitted). */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:8000';
const baseOrigin = new URL(base).origin;
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 5000 });
const button = (root, name) => root.getByRole('button', { name, exact: true });
const text = (root, name) => root.getByText(name, { exact: true });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 720 }]) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
      const forbiddenRequests = [];
      const runtimeErrors = [];
      page.on('request', r => {
        if (new URL(r.url()).origin !== baseOrigin || r.method() !== 'GET') forbiddenRequests.push(r.url());
      });
      page.on('pageerror', e => runtimeErrors.push(e.message));
      page.on('console', msg => {
        if (/Content Security Policy|Refused to execute/.test(msg.text()) && msg.type() === 'error') runtimeErrors.push(msg.text());
      });
      await page.route('**/*', route => {
        const request = route.request();
        return new URL(request.url()).origin === baseOrigin && request.method() === 'GET'
          ? route.continue() : route.abort();
      });
      await page.goto(base);
      const demo = page.locator('#demoShopDialog');
      await button(page, 'Пройти демо-покупку').click();
      await visible(demo);
      assert(await demo.evaluate(el => el.scrollWidth <= el.clientWidth));
      await visible(demo.getByText(/^Тестовый ящик:/));
      await button(demo, 'Панель продавца').click();
      await visible(text(demo, 'Пока пусто. Оформите тестовый заказ как покупатель.'));
      await page.keyboard.press('Escape');
      assert(!(await demo.isVisible()));
      await page.getByRole('searchbox', { name: 'Поиск товаров' }).fill('яблоки');
      const apple = page.locator('#catalogMount').locator('.product-card').filter({ has: page.getByRole('heading', { name: 'Яблоки', exact: true }) });
      await button(apple, '+ В пакет').click();
      // Real pointer click after editing the input must not be swallowed by blur.
      const qty = apple.locator('[data-qty-input]');
      const plus = apple.locator('[data-inc]');
      await qty.fill('3');
      await plus.scrollIntoViewIfNeeded();
      const rect = await plus.boundingBox();
      assert(rect);
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      assert.equal(await qty.inputValue(), '4');
      await qty.fill('5');
      await qty.press('Tab');
      assert.equal(await qty.inputValue(), '5');
      assert(await plus.evaluate(el => document.activeElement === el));
      await qty.fill('');
      await qty.press('Tab');
      assert.equal(await qty.inputValue(), '5');
      await qty.fill('1');
      await qty.press('Tab');
      assert.equal(await qty.inputValue(), '1');
      await button(page, 'Открыть корзину').click();
      const cart = page.locator('#cartDialog');
      const draftLink = await cart.getByRole('link', { name: 'Открыть черновик в Telegram' }).getAttribute('href');
      assert(draftLink.startsWith('https://t.me/ssrjkk?text='));
      await button(cart, 'Проверить корзину в демо').click();
      await visible(demo);
      await visible(text(demo, 'Копия вашей корзины'));
      const total = demo.locator('.demo-shop-total strong');
      assert.match(await total.innerText(), /240/);
      await demo.getByRole('radio', { name: /Курьер/ }).check();
      assert.match(await total.innerText(), /490/);
      await button(demo, 'Оформить тестовый заказ').click();
      await visible(demo.locator('h3').filter({ hasText: /DEMO-[0-9A-F]{8}/ }));
      const id = (await demo.locator('h3').innerText()).match(/DEMO-[0-9A-F]{8}/)[0];
      await button(demo, 'Проверить отказ оплаты').click();
      await visible(demo.getByRole('status').filter({ hasText: 'оплата не прошла' }));
      await button(demo, 'Панель продавца').click();
      await visible(demo.getByText('Новый · Ожидает тестовой оплаты', { exact: true }));
      assert.equal(await demo.getByRole('button', { name: /Сменить статус/ }).count(), 0);
      await button(demo, 'Покупатель').click();
      await button(demo, 'Подтвердить тестовую оплату').click();
      await visible(demo.getByRole('status').filter({ hasText: 'Списаний не было' }));
      await button(demo, 'Открыть панель продавца').click();
      await visible(demo.getByText(id + ' · 490 ₽', { exact: true }));
      await button(demo, 'Сменить статус: Собирается').click();
      await button(demo, 'Покупатель').click();
      await visible(text(demo, 'Статус: Собирается'));
      await button(demo, 'Закрыть демо').click();
      await button(page, 'Открыть корзину').click();
      assert.equal(await cart.getByRole('link', { name: 'Открыть черновик в Telegram' }).getAttribute('href'), draftLink);
      await page.goto(base + '/#demo-order');
      await visible(text(demo, 'Тестовый заказ ' + id));
      await visible(text(demo, 'Статус: Собирается'));
      await page.reload();
      await visible(text(demo, 'Статус: Собирается'));
      await button(demo, 'Панель продавца').click();
      await button(demo, 'Сменить статус: Готов к выдаче').click();
      await button(demo, 'Сменить статус: Выполнен').click();
      await button(demo, 'Покупатель').click();
      await visible(text(demo, 'Статус: Выполнен'));
      await button(demo, 'Закрыть демо').click();
      await page.getByRole('button', { name: /^В подарок с лентой/ }).click();
      await button(page, 'Пройти демо с этим ящиком').click();
      await visible(text(demo, 'Тестовый ящик: В подарок с лентой'));
      await demo.getByRole('link', { name: 'Настроить 3D-ящик' }).click();
      assert.equal(new URL(page.url()).hash, '#builder');
      assert.deepEqual(forbiddenRequests, []);
      assert.deepEqual(runtimeErrors, []);
      await page.close();
      console.log('OK:', viewport.width, 'px — demo, payment retry, order lifecycle, persistence, no external requests, Telegram unchanged');
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
