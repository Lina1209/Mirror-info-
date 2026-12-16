const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const accountHtml = fs.readFileSync(path.join(root, 'account.html'), 'utf8');
const orderJs = fs.readFileSync(path.join(root, 'order.js'), 'utf8');
const accountScript = accountHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!accountScript) throw new Error('Account history script not found');

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      if (location.pathname !== '/account') return;
      localStorage.setItem('mirror_translator_orders', JSON.stringify([{
        id: 'request-1',
        status: 'Новая',
        service: '<img src=x onerror=window.pwned=1>',
        lang: 'Русский',
        format: 'PDF',
        chars: 1250,
        estimate: '500 ₽',
        createdAt: '2026-12-16T08:00:00.000Z'
      }]));
    });
    await page.route('https://mirror.test/account', route => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html><body>
        <span id="accOrdersCount"></span>
        <button id="clearHistoryBtn" class="hidden">Очистить</button>
        <div id="ordersList"></div>
        <script>${accountScript.replace(/<\\/script/gi, '<\\/script')}</script>
      </body></html>`
    }));
    await page.goto('https://mirror.test/account');
    await page.waitForFunction(() => document.querySelector('#accOrdersCount')?.textContent === '1');
    const safeRender = await page.evaluate(() => ({
      count: document.querySelector('#accOrdersCount').textContent,
      imageCount: document.querySelectorAll('#ordersList img').length,
      literalText: document.querySelector('#ordersList').textContent.includes('<img src=x onerror=window.pwned=1>'),
      pwned: window.pwned === 1
    }));
    assert.deepEqual(safeRender, { count: '1', imageCount: 0, literalText: true, pwned: false });

    await page.click('#clearHistoryBtn');
    assert.equal(await page.evaluate(() => localStorage.getItem('mirror_translator_orders')), null);

    await page.route('https://mirror.test/order', route => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html><body>
        <form id="orderForm">
          <input name="orderName" value="Test Person">
          <input name="orderEmail" value="private@example.test">
          <input name="orderPhone" value="+70000000000">
          <input name="orderService" value="Перевод текста">
          <input name="orderLang" value="Русский">
          <input name="orderFormat" value="PDF">
          <input name="orderChars" value="2000">
          <textarea name="orderComment">private note</textarea>
          <button id="orderSubmit" type="submit">Send</button>
        </form>
        <div id="orderStatus" class="hidden"><span></span></div>
        <div id="orderSuccess" class="hidden"><span id="orderSuccessText"></span></div>
        <div id="orderEstimate">700 ₽</div>
        <script>${orderJs}</script>
      </body></html>`
    }));
    await page.addInitScript(() => {
      window.AppAPI = {
        submitOrder: async () => ({ ok: true, id: 'server-request-42', notificationsSent: true })
      };
    });
    await page.goto('https://mirror.test/order');
    await page.click('#orderSubmit');
    await page.waitForFunction(() => {
      const rows = JSON.parse(localStorage.getItem('mirror_translator_orders') || '[]');
      return rows.some(row => row.id === 'server-request-42');
    });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mirror_translator_orders')));
    const row = saved.find(item => item.id === 'server-request-42');
    assert.ok(row, 'Accepted server order should be saved to local history');
    assert.equal(row.format, 'PDF');
    assert.equal(row.chars, 2000);
    assert.equal(Object.hasOwn(row, 'email'), false);
    assert.equal(Object.hasOwn(row, 'phone'), false);
    assert.equal(Object.hasOwn(row, 'comment'), false);

    process.stdout.write('Customer order history browser tests: OK\\n');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\\n`);
  process.exitCode = 1;
});
