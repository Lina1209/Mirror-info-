const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

const indexHtml = fs.readFileSync('index.html', 'utf8');
const translatorSource = fs.readFileSync('translate-core.js', 'utf8');
assert.match(indexHtml, /id="downloadBtnLabel"/, 'Download button must expose a dynamic filename label');
assert.doesNotMatch(indexHtml, /Исходная вёрстка документа пока не сохраняется/, 'Landing page must not claim all source layout is discarded');
assert.match(translatorSource, /Скачать перевод \(\.\$\{extension\.toLowerCase\(\)\}\)/, 'Download label must show the actual exported extension');
assert.match(translatorSource, /const translationSelection = selectionVersion/, 'A translation must capture the active file selection version');
assert.match(translatorSource, /if \\(!isCurrentTranslation\\(\\)\\) return;/, 'Stale translation results must be discarded after asynchronous work');
assert.match(translatorSource, /const translatedFile = await window\\.MirrorPackageProcessor\\.translate/, 'Package translation must remain local until its selection is revalidated');
const readerHtml = fs.readFileSync('book.html', 'utf8');
assert.match(
  readerHtml,
  /\$flipbook\.hasClass\('reader-fallback'\)[\s\S]*?children\(\)\.eq\(currentPageNum - 1\)/,
  'Reader speech must read the active physical page when Turn.js fallback is active'
);

assert.doesNotMatch(
  readerHtml,
  /querySelectorAll\('p,\s*div'\)/,
  'EPUB import must not collect both paragraphs and their parent divs'
);
assert.match(
  readerHtml,
  /if\s*\(buffer\.length\)\s*\{\s*chapters\.push\(\{\s*heading:\s*`Страницы \$\{bufferStartPage\}–\$\{bufferEndPage\}`/s,
  'PDF import must flush its final text buffer even when the last physical page is blank'
);
async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><head></head><body></body></html>');
    await page.addScriptTag({ path: require.resolve('jszip/dist/jszip.min.js') });
    for (const path of ['epub-fb2-processor.js', 'document-package-processor.js', 'visual-document-processor.js']) {
      await page.addScriptTag({ content: fs.readFileSync(path, 'utf8') });
    }

    const bookResults = await page.evaluate(async () => {
      const zip = new JSZip();
      zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
      zip.file('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
      zip.file('OEBPS/content.opf', '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="c" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="cover" href="cover.png" media-type="image/png"/></manifest><spine><itemref idref="c"/></spine></package>');
      zip.file('OEBPS/chapter.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Hello book</p><p>Second paragraph</p></body></html>');
      const cover = new Uint8Array([1,2,3,4,255]);
      zip.file('OEBPS/cover.png', cover);
      const epubBlob = await zip.generateAsync({type:'blob'});
      const epub = new File([epubBlob], 'sample.epub', {type:'application/epub+zip'});
      const translated = await MirrorDocumentProcessor.translateEpub(epub, async s => 'RU:' + s);
      const out = await JSZip.loadAsync(await translated.arrayBuffer());
      const xhtml = await out.file('OEBPS/chapter.xhtml').async('text');
      const coverOut = Array.from(await out.file('OEBPS/cover.png').async('uint8array'));
      const names = Object.keys(out.files);
      const fb2 = new File(['<?xml version="1.0" encoding="UTF-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Untouched title</book-title><author><first-name>Author</first-name></author></title-info></description><body><section><p>Hello FB2</p></section></body></FictionBook>'], 'sample.fb2', {type:'application/x-fictionbook+xml'});
      const translatedFb2 = await MirrorDocumentProcessor.translateFb2(fb2, async s => 'RU:' + s);
      const fb2Text = await translatedFb2.text();
      let epubEmptyRejected = false;
      try { await MirrorDocumentProcessor.translateEpub(epub, async () => ''); }
      catch (error) { epubEmptyRejected = /пустой фрагмент/i.test(error.message); }
      let fb2EmptyRejected = false;
      try { await MirrorDocumentProcessor.translateFb2(fb2, async () => ''); }
      catch (error) { fb2EmptyRejected = /пустой фрагмент/i.test(error.message); }
      const fb2Zip = new JSZip();
      fb2Zip.file('Book/book.fb2', await fb2.arrayBuffer());
      fb2Zip.file('Book/cover.bin', new Uint8Array([9,8,7,6]));
      const fb2ZipBlob = await fb2Zip.generateAsync({type:'blob'});
      const fb2ZipFile = new File([fb2ZipBlob], 'book.fb2.zip', {type:'application/zip'});
      const translatedFb2Zip = await MirrorPackageProcessor.translate(fb2ZipFile, async value => 'RU:' + value);
      const fb2ZipOut = await JSZip.loadAsync(await translatedFb2Zip.blob.arrayBuffer());
      const zippedBook = await fb2ZipOut.file('Book/book.fb2').async('text');
      const zippedCover = Array.from(await fb2ZipOut.file('Book/cover.bin').async('uint8array'));
      const rtfFile = new File(['{\\rtf1\\ansi\\ansicpg1252 Hello \\b bold\\b0 world}'], 'sample.rtf', {type:'application/rtf'});
      const rtfResult = await MirrorPackageProcessor.translate(rtfFile, async value => 'RU:' + value);
      const rtfText = await rtfResult.blob.text();
      return { xhtml, coverOut, names, fb2Text, epubEmptyRejected, fb2EmptyRejected, mime: await out.file('mimetype').async('text'), zippedBook, zippedCover, rtfText, rtfFilename:rtfResult.filename };
    });
    assert.match(bookResults.xhtml, /RU:Hello book/);
    assert.match(bookResults.xhtml, /RU:Second paragraph/);
    assert.deepEqual(bookResults.coverOut, [1,2,3,4,255]);
    assert.equal(bookResults.names[0], 'mimetype');
    assert.equal(bookResults.mime, 'application/epub+zip');
    assert.match(bookResults.fb2Text, /RU:Hello FB2/);
    assert.match(bookResults.fb2Text, /Untouched title/);
    assert.match(bookResults.zippedBook, /RU:Hello FB2/);
    assert.equal(bookResults.epubEmptyRejected, true, 'EPUB export must reject empty translation fragments');
    assert.equal(bookResults.fb2EmptyRejected, true, 'FB2 export must reject empty translation fragments');
    assert.deepEqual(bookResults.zippedCover, [9,8,7,6]);
    assert.equal(bookResults.rtfFilename, 'sample.translated.rtf');
    assert.match(bookResults.rtfText, /\\b/);
    assert.match(bookResults.rtfText, /RU:/);
    
    const visualResults = await page.evaluate(async () => {
      window.Tesseract = {
        async createWorker() {
          return { async recognize() {
            return { data: { lines: [{ text: 'Hello scan', confidence: 95, bbox: {x0:10,y0:12,x1:85,y1:30} }] } };
          } };
        }
      };
      const canvas = document.createElement('canvas');
      canvas.width = 120; canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,120,48);
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const file = new File([png], 'scan.png', {type:'image/png'});
      const result = await MirrorVisualProcessor.translate(file, async s => 'Привет скан', () => {});
      const bitmap = await createImageBitmap(result.blob);
      const info = { width: bitmap.width, height: bitmap.height, filename: result.filename, changed: result.changed };
      bitmap.close();
      return info;
    });
    assert.deepEqual(visualResults, { width:120, height:48, filename:'scan.translated.png', changed:1 });

    const visualEmptyPage = await browser.newPage();
    await visualEmptyPage.setContent('<!doctype html><html><head></head><body></body></html>');
    await visualEmptyPage.addScriptTag({ content: fs.readFileSync('visual-document-processor.js', 'utf8') });
    const visualEmptyResults = await visualEmptyPage.evaluate(async () => {
      window.Tesseract = {
        async createWorker() {
          return { async recognize() {
            return { data: { lines: [{ text:'Original scan text', confidence:96, bbox:{x0:10,y0:10,x1:100,y1:30} }] } };
          } };
        }
      };
      const canvas = document.createElement('canvas');
      canvas.width = 140; canvas.height = 50;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,140,50);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const file = new File([blob], 'empty-response.png', {type:'image/png'});
      const outcomes = [];
      for (const response of [() => [''], () => ['  '], () => [null], () => []]) {
        try {
          await MirrorVisualProcessor.translate(file, async () => response(), () => {});
          outcomes.push('exported');
        } catch (error) {
          outcomes.push(error.message);
        }
      }
      return outcomes;
    });
    assert.equal(visualEmptyResults.length, 4);
    for (const outcome of visualEmptyResults) assert.match(outcome, /пустой или некорректный фрагмент/i);
    const noOcrPage = await browser.newPage();
    await noOcrPage.setContent('<!doctype html><html><head></head><body></body></html>');
    await noOcrPage.addScriptTag({ content: fs.readFileSync('visual-document-processor.js', 'utf8') });
    const noOcrTextError = await noOcrPage.evaluate(async () => {
      window.Tesseract = { async createWorker() { return { async recognize() { return { data: { lines: [] } }; } }; } };
      const canvas = document.createElement('canvas'); canvas.width=80; canvas.height=40;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      try { await MirrorVisualProcessor.translate(new File([blob], 'blank.png', {type:'image/png'}), async () => 'unused', () => {}); return ''; }
      catch (error) { return error.message; }
    });
    assert.match(noOcrTextError, /не найден читаемый текст/i, 'Image export must reject files with no recognized text');
    await noOcrPage.close();
    await visualEmptyPage.close();

    const backgroundSafety = await page.evaluate(async () => {
      window.Tesseract = {
        async createWorker() {
          return { async recognize() {
            return { data: { lines: [{ text:'Text over photo', confidence:96, bbox:{x0:35,y0:30,x1:180,y1:65} }] } };
          } };
        }
      };
      const canvas = document.createElement('canvas');
      canvas.width = 240; canvas.height = 100;
      const ctx = canvas.getContext('2d');
      const gradient = ctx.createLinearGradient(0, 0, 240, 100);
      gradient.addColorStop(0, '#163b72');
      gradient.addColorStop(.5, '#e7b35b');
      gradient.addColorStop(1, '#276342');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 240, 100);
      const before = ctx.getImageData(0, 0, 240, 100).data;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const file = new File([blob], 'photo-background.png', {type:'image/png'});
      let error = '';
      try {
        await MirrorVisualProcessor.translate(file, async () => 'Переведённый текст', () => {});
      } catch (e) {
        error = e.message;
      }
      const after = ctx.getImageData(0, 0, 240, 100).data;
      let changedPixels = 0;
      for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changedPixels++;
      return { error, changedPixels };
    });
    assert.match(backgroundSafety.error, /неоднородного изображения|рисунка/i);
    assert.equal(backgroundSafety.changedPixels, 0);

    const pdfResults = await page.evaluate(async () => {
      window.pdfjsLib = {
        GlobalWorkerOptions: {},
        getDocument() {
          return { promise: Promise.resolve({ numPages: 2, async getPage() {
            return {
              getViewport({scale}) { return {width: 100*scale, height: 140*scale}; },
              async getTextContent() { return {items:[]}; },
              async render({canvasContext}) { canvasContext.fillStyle='#fff'; canvasContext.fillRect(0,0,canvasContext.canvas.width,canvasContext.canvas.height); return {promise:Promise.resolve()}; },
              cleanup() {}
            };
          } }) };
        }
      };
      window.jspdf = { jsPDF: class {
        constructor() { this.pages=1; }
        addImage() {}
        addPage() { this.pages++; }
        output() { window.__pdfPageCount=this.pages; return new Blob(['mock-pdf'], {type:'application/pdf'}); }
      }};
      const pdf = new File([new Uint8Array([1,2,3])], 'scan.pdf', {type:'application/pdf'});
      const result = await MirrorVisualProcessor.translate(pdf, async () => 'Перевод страницы', () => {});
      return { filename: result.filename, changed: result.changed, pages: window.__pdfPageCount, type: result.blob.type };
    });
    assert.deepEqual(pdfResults, { filename:'scan.translated.pdf', changed:2, pages:2, type:'application/pdf' });
    // Real OCR smoke test: Tesseract.js downloads its actual runtime and rus+eng model.
    const realPage = await browser.newPage();
    await realPage.setContent('<!doctype html><html><head></head><body></body></html>');
    await realPage.addScriptTag({ content: fs.readFileSync('visual-document-processor.js', 'utf8') });
    await realPage.addScriptTag({ url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js' });
    await realPage.addScriptTag({ url: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js' });
    const realResults = await realPage.evaluate(async () => {
      const source = document.createElement('canvas');
      source.width = 1200;
      source.height = 260;
      const c = source.getContext('2d');
      c.fillStyle = '#fff';
      c.fillRect(0, 0, source.width, source.height);
      c.fillStyle = '#111';
      c.font = 'bold 86px Arial';
      c.textBaseline = 'middle';
      c.fillText('HELLO SCANNED PAGE', 45, 130);
      const png = await new Promise(resolve => source.toBlob(resolve, 'image/png'));
      const imageFile = new File([png], 'real-scan.png', { type: 'image/png' });
      const imageResult = await MirrorVisualProcessor.translate(imageFile, async () => 'ПРИВЕТ СКАН', () => {});
      if (!imageResult.translatedText.trim()) throw new Error('Real OCR did not return recognized image text');

      const pdfMaker = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: [900, 240] });
      pdfMaker.addImage(source.toDataURL('image/png'), 'PNG', 0, 0, 900, 195);
      pdfMaker.addPage([900, 240], 'landscape');
      pdfMaker.addImage(source.toDataURL('image/png'), 'PNG', 0, 0, 900, 195);
      const pdfBlob = pdfMaker.output('blob');
      const pdfFile = new File([pdfBlob], 'real-scanned-book.pdf', { type: 'application/pdf' });
      const pdfResult = await MirrorVisualProcessor.translate(pdfFile, async () => 'ПРИВЕТ СТРАНИЦА', () => {});
      if (!pdfResult.translatedText.trim()) throw new Error('Real OCR did not return recognized PDF text');
      const outputPdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await pdfResult.blob.arrayBuffer()) }).promise;
      const outputBitmap = await createImageBitmap(imageResult.blob);
      const outputCanvas = document.createElement('canvas');
      outputCanvas.width = outputBitmap.width;
      outputCanvas.height = outputBitmap.height;
      const outputContext = outputCanvas.getContext('2d');
      outputContext.drawImage(outputBitmap, 0, 0);
      const originalPixels = c.getImageData(0, 0, source.width, source.height).data;
      const translatedPixels = outputContext.getImageData(0, 0, outputCanvas.width, outputCanvas.height).data;
      let changedPixels = 0;
      for (let i = 0; i < originalPixels.length; i += 4) {
        if (Math.abs(originalPixels[i] - translatedPixels[i]) +
            Math.abs(originalPixels[i + 1] - translatedPixels[i + 1]) +
            Math.abs(originalPixels[i + 2] - translatedPixels[i + 2]) > 45) changedPixels++;
      }
      outputBitmap.close();
      if (changedPixels < 100) throw new Error('Translated image pixels were not visibly reconstructed');
      return {
        imageText: imageResult.translatedText,
        imageSize: [outputCanvas.width, outputCanvas.height],
        imageChangedPixels: changedPixels,
        pdfText: pdfResult.translatedText,
        pdfPages: outputPdf.numPages,
        pdfFilename: pdfResult.filename
      };
    });
    assert.match(realResults.imageText, /ПРИВЕТ СКАН/);
    assert.match(realResults.pdfText, /ПРИВЕТ СТРАНИЦА/);
    assert.equal(realResults.pdfPages, 2);
    assert.equal(realResults.pdfFilename, 'real-scanned-book.translated.pdf');
    console.log('REAL Tesseract OCR on generated scan image: PASS');
    console.log('REAL PDF.js + Tesseract OCR on 2-page scanned PDF: PASS');
    console.log('EPUB/FB2 browser translation + cover preservation: PASS');
    console.log('Image OCR/reconstruction pipeline (stubbed OCR): PASS');
    console.log('Scanned-PDF page reconstruction pipeline (stubbed PDF/OCR): PASS');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
