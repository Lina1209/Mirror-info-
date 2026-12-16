const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

const routeSource = fs.readFileSync('functions/api/translate.js', 'utf8')
  .replace(
    "import { json } from '../_lib/orders.js';",
    `function json(data, status = 200) {
      return new Response(JSON.stringify(data), {
        status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }`
  );
const clientSource = fs.readFileSync('api.js', 'utf8');

async function loadRoute() {
  return import(`data:text/javascript;base64,${Buffer.from(routeSource).toString('base64')}`);
}

async function testServerRoute() {
  const { onRequestPost } = await loadRoute();
  const originalFetch = global.fetch;
  let captured = null;

  try {
    global.fetch = async (url, options) => {
      captured = { url: String(url), options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ translatedText: 'Привет' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    };

    const response = await onRequestPost({
      request: new Request('https://mirror.test/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello', source: 'en', target: 'ru' })
      }),
      env: {}
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.translatedText, 'Привет');
    assert.equal(result.provider, 'LibreTranslate');
    assert.equal(captured.url, 'https://libretranslate-engine-lina.onrender.com/translate');
    assert.deepEqual(captured.body, { q: 'Hello', source: 'en', target: 'ru', format: 'text' });

    await onRequestPost({
      request: new Request('https://mirror.test/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello', source: 'en', target: 'ru' })
      }),
      env: {
        LIBRETRANSLATE_URL: 'https://engine.example/api/',
        LIBRETRANSLATE_API_KEY: 'test-only-key'
      }
    });
    assert.equal(captured.url, 'https://engine.example/api/translate');
    assert.equal(captured.body.api_key, 'test-only-key');

    for (const [body, expectedStatus] of [
      ['null', 400],
      [JSON.stringify({ text: 'x'.repeat(5001), source: 'en', target: 'ru' }), 413],
      [JSON.stringify({ text: 'Hello', source: 'en', target: 'kk' }), 422]
    ]) {
      const rejected = await onRequestPost({
        request: new Request('https://mirror.test/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body
        }),
        env: {}
      });
      assert.equal(rejected.status, expectedStatus);
    }

    global.fetch = async () => new Response(JSON.stringify({ translatedText: '   ' }), { status: 200 });
    const empty = await onRequestPost({
      request: new Request('https://mirror.test/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello', source: 'en', target: 'ru' })
      }),
      env: {}
    });
    assert.equal(empty.status, 502, 'Empty engine output must be rejected');

    global.fetch = async () => { throw new Error('offline'); };
    const unavailable = await onRequestPost({
      request: new Request('https://mirror.test/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Hello', source: 'en', target: 'ru' })
      }),
      env: {}
    });
    assert.equal(unavailable.status, 502);
  } finally {
    global.fetch = originalFetch;
  }
}

async function testBrowserClient() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><head></head><body></body></html>');
    await page.evaluate(() => {
      window.calls = [];
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
        if (url === '/api/translate') {
          if (window.calls.length === 1) {
            return { ok: true, async json() { return { translatedText: 'Привет от собственного движка' }; } };
          }
          return { ok: false, async json() { return { error: 'offline' }; } };
        }
        return {
          ok: true,
          async json() { return [[['Hello from fallback', 'Hello']]]; }
        };
      };
    });
    await page.addScriptTag({ content: clientSource });

    const own = await page.evaluate(() => window.AppAPI.translate('Hello', 'en', 'ru'));
    assert.equal(own, 'Привет от собственного движка');
    const ownCalls = await page.evaluate(() => window.calls.slice());
    assert.equal(ownCalls.length, 1);
    assert.equal(ownCalls[0].url, '/api/translate');
    assert.deepEqual(ownCalls[0].body, { text: 'Hello', source: 'en', target: 'ru' });

    const fallback = await page.evaluate(() => window.AppAPI.translate('Hello', 'en', 'ru'));
    assert.equal(fallback, 'Hello from fallback');
    const calls = await page.evaluate(() => window.calls.map(call => call.url));
    assert.deepEqual(calls, [
      '/api/translate',
      '/api/translate',
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ru&dt=t&q=Hello'
    ]);

    const otherLanguage = await page.evaluate(() => window.AppAPI.translate('Hello', 'en', 'kk'));
    assert.equal(otherLanguage, 'Hello from fallback');
    const lastCall = await page.evaluate(() => window.calls.at(-1).url);
    assert.match(lastCall, /tl=kk/);
  } finally {
    await browser.close();
  }
}

async function main() {
  await testServerRoute();
  await testBrowserClient();
  process.stdout.write('LibreTranslate provider and fallback tests: OK\\n');
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\\n`);
  process.exitCode = 1;
});
