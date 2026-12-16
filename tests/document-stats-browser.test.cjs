const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

const root = process.cwd();
const core = fs.readFileSync(`${root}/translate-core.js`, 'utf8');
const counter = fs.readFileSync(`${root}/document-counter.js`, 'utf8');

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head></head><body>
      <input id="fileInput" type="file">
      <input id="galleryInput" type="file">
      <textarea id="textInput"></textarea>
      <section id="documentStats" class="hidden">
        <span id="docStatCharacters"></span>
        <span id="docStatWords"></span>
        <span id="docStatStandardPages"></span>
        <span id="docStatWordPages"></span>
        <span id="docStatPhysicalPages"></span>
        <span id="docStatSource"></span>
      </section>
      <input id="calcChars">
      <select id="calcFormat">
        <option value="text">Текст</option>
        <option value="document">Документ</option>
        <option value="scan">Скан</option>
      </select>
      <div id="fileChip" class="is-hidden"></div>
      <span id="fileChipName"></span><span id="fileChipMeta"></span>
      <div id="progressWrap" class="hidden"></div>
      <div id="resultWrap" class="hidden"></div>
      <div id="photoPreview"></div>
      <button id="fileRemove"></button><button id="clearBtn"></button>
      <button id="translateBtn"></button>
    </body></html>`);
    await page.addScriptTag({ content: counter });
    await page.addScriptTag({ content: core });
    await page.evaluate(() => document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true })));

    await page.locator('#fileInput').setInputFiles({
      name: 'sample.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('A sample document with enough words for a reliable count.')
    });
    await page.locator('#fileInput').dispatchEvent('change');
    await page.waitForFunction(() => document.querySelector('#docStatCharacters')?.textContent === '57');

    const textStats = await page.evaluate(() => ({
      visible: !document.querySelector('#documentStats').classList.contains('hidden'),
      characters: document.querySelector('#docStatCharacters').textContent,
      words: document.querySelector('#docStatWords').textContent,
      source: document.querySelector('#docStatSource').textContent,
      calculatorCharacters: document.querySelector('#calcChars').value,
      calculatorFormat: document.querySelector('#calcFormat').value,
      physicalPages: document.querySelector('#docStatPhysicalPages').textContent
    }));
    assert.equal(textStats.visible, true);
    assert.equal(textStats.characters, '57');
    assert.equal(textStats.words, '10');
    assert.match(textStats.source, /sample\.txt/);
    assert.equal(textStats.calculatorCharacters, '57');
    assert.equal(textStats.calculatorFormat, 'text');
    assert.equal(textStats.physicalPages, 'Не определяется для этого формата');

    await page.evaluate(() => {
      window.pdfjsLib = {
        GlobalWorkerOptions: {},
        getDocument: () => ({ promise: Promise.resolve({
          numPages: 3,
          async getPage() {
            return {
              async getTextContent() {
                return { items: [{ str: 'This PDF page contains more than twenty five characters.' }] };
              }
            };
          }
        }) })
      };
    });
    await page.locator('#fileInput').setInputFiles({
      name: 'sample.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from([1, 2, 3, 4])
    });
    await page.locator('#fileInput').dispatchEvent('change');
    await page.waitForFunction(() => document.querySelector('#docStatPhysicalPages')?.textContent === '3');
    const pdfStats = await page.evaluate(() => ({
      characters: document.querySelector('#docStatCharacters').textContent,
      physicalPages: document.querySelector('#docStatPhysicalPages').textContent,
      source: document.querySelector('#docStatSource').textContent,
      calculatorFormat: document.querySelector('#calcFormat').value
    }));
    assert.equal(pdfStats.physicalPages, '3');
    assert.match(pdfStats.source, /sample\.pdf/);
    assert.equal(pdfStats.calculatorFormat, 'scan');
    assert.ok(Number(pdfStats.characters.replace(/\D/g, '')) > 25);

    const formatChecks = await page.evaluate(() => {
      const dispatch = (fileName, text = 'A😀') => {
        window.dispatchEvent(new CustomEvent('mirror-info:document-loaded', {
          detail: { fileName, text }
        }));
        return {
          format: document.querySelector('#calcFormat').value,
          characters: document.querySelector('#docStatCharacters').textContent
        };
      };
      return {
        xlsx: dispatch('table.xlsx'),
        pptx: dispatch('slides.pptx'),
        odt: dispatch('letter.odt'),
        fb2zip: dispatch('book.fb2.zip'),
        rtf: dispatch('notes.rtf'),
        jpeg: dispatch('photo.jpeg')
      };
    });
    for (const name of ['xlsx', 'pptx', 'odt', 'fb2zip', 'rtf']) {
      assert.equal(formatChecks[name].format, 'document', `${name} must use document pricing`);
    }
    assert.equal(formatChecks.jpeg.format, 'scan', 'JPEG must use scan pricing');
    assert.equal(formatChecks.fb2zip.characters, '2',
      'Unicode code-point counting must count a supplementary-plane symbol as one character');

    await page.locator('#clearBtn').click();
    await page.waitForFunction(() => document.querySelector('#documentStats').classList.contains('hidden'));
    assert.equal(await page.locator('#calcChars').inputValue(), '',
      'Clearing the selected document must also clear its stale character count from the calculator');

    process.stdout.write('Document statistics and calculator bridge tests: OK\\n');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\\n`);
  process.exitCode = 1;
});
