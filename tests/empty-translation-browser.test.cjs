const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

const core = fs.readFileSync('translate-core.js', 'utf8');

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      const nativeSetTimeout = window.setTimeout.bind(window);
      window.setTimeout = (callback, _delay, ...args) => nativeSetTimeout(callback, 0, ...args);
      window.AppAPI = {
        calls: 0,
        async translate() {
          this.calls++;
          return '   ';
        }
      };
    });
    await page.setContent(`<!doctype html><html><head></head><body>
      <textarea id="textInput">A sentence to translate.</textarea>
      <select id="srcLang"><option value="auto" selected>Auto</option></select>
      <select id="tgtLang"><option value="ru" selected>Russian</option></select>
      <button id="translateBtn">Translate</button>
      <div id="errorWrap" class="hidden"><span id="errorText"></span></div>
      <div id="progressWrap" class="hidden">
        <div id="progressBar"></div><span id="progressPercent"></span><span id="progressLabel"></span>
      </div>
      <div id="resultWrap" class="hidden">
        <span id="resultText"></span><span id="resultMeta"></span><span id="resultNote"></span>
      </div>
    </body></html>`);
    await page.addScriptTag({ content: core });
    await page.evaluate(() => document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true })));
    await page.locator('#translateBtn').click();
    await page.waitForFunction(() => !document.querySelector('#errorWrap').classList.contains('hidden'));
    const failed = await page.evaluate(() => ({
      calls: window.AppAPI.calls,
      error: document.querySelector('#errorText').textContent,
      resultVisible: !document.querySelector('#resultWrap').classList.contains('hidden'),
      buttonDisabled: document.querySelector('#translateBtn').disabled
    }));
    assert.equal(failed.calls, 3, 'Empty results must be retried up to the configured limit');
    assert.match(failed.error, /пустой фрагмент/i);
    assert.equal(failed.resultVisible, false, 'Empty translation must never be presented as a successful result');
    assert.equal(failed.buttonDisabled, false, 'Translate button must be re-enabled after failure');

    await page.evaluate(() => {
      window.AppAPI.calls = 0;
      window.AppAPI.translate = async function () {
        this.calls++;
        return this.calls === 1 ? '' : 'Перевод готов';
      };
    });
    await page.locator('#translateBtn').click();
    await page.waitForFunction(() => !document.querySelector('#resultWrap').classList.contains('hidden'));
    const recovered = await page.evaluate(() => ({
      calls: window.AppAPI.calls,
      result: document.querySelector('#resultText').textContent
    }));
    assert.equal(recovered.calls, 2, 'A valid response after an empty response should succeed on retry');
    assert.equal(recovered.result, 'Перевод готов');

    process.stdout.write('Empty translation response browser tests: OK\\n');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\\n`);
  process.exitCode = 1;
});
