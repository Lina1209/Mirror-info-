const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const JSZip = require('jszip');

async function loadProcessor() {
  const context = {
    window: { JSZip },
    JSZip,
    File,
    Blob,
    TextEncoder,
    TextDecoder,
    console,
  };
  vm.runInNewContext(fs.readFileSync('document-package-processor.js', 'utf8'), context, {
    filename: 'document-package-processor.js',
  });
  return context.window.MirrorPackageProcessor;
}

async function run() {
  const processor = await loadProcessor();
  const cover = Buffer.from([0, 1, 2, 3, 254, 255]);
  const styles = '<w:styles><w:style w:styleId="Normal"/></w:styles>';
  const doc = new JSZip();
  doc.file('[Content_Types].xml', '<Types/>');
  doc.file('word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Hello </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>world</w:t></w:r></w:p></w:body></w:document>');
  doc.file('word/styles.xml', styles);
  doc.file('word/media/cover.png', cover);
  doc.file('word/_rels/document.xml.rels', '<Relationships/>');
  const docBlob = await doc.generateAsync({ type: 'blob' });
  const docFile = new File([docBlob], 'sample.docx');
  const docResult = await processor.translate(docFile, async value => value === 'Hello world' ? 'Привет мир' : value);
  assert.equal(docResult.filename, 'sample.translated.docx');
  const docOut = await JSZip.loadAsync(await docResult.blob.arrayBuffer());
  const xml = await docOut.file('word/document.xml').async('string');
  assert.match(xml, /Привет/);
  assert.match(xml, /мир/);
  assert.match(xml, /<w:b\/>/);
  assert.match(xml, /<w:i\/>/);
  assert.equal(await docOut.file('word/styles.xml').async('string'), styles);
  assert.deepEqual(Buffer.from(await docOut.file('word/media/cover.png').async('uint8array')), cover);
  assert.equal(await docOut.file('word/_rels/document.xml.rels').async('string'), '<Relationships/>');

  const xlsx = new JSZip();
  const shared = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Hello sheet</t></si></sst>';
  const sheet = '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="A2"><f>SUM(1,2)</f><v>3</v></c></row></sheetData></worksheet>';
  xlsx.file('xl/sharedStrings.xml', shared);
  xlsx.file('xl/worksheets/sheet1.xml', sheet);
  xlsx.file('xl/media/image1.png', cover);
  const xlsxBlob = await xlsx.generateAsync({ type: 'blob' });
  const xlsxFile = new File([xlsxBlob], 'table.xlsx');
  const xlsxResult = await processor.translate(xlsxFile, async value => value.replace('Hello', 'Привет'));
  assert.equal(xlsxResult.filename, 'table.translated.xlsx');
  const xlsxOut = await JSZip.loadAsync(await xlsxResult.blob.arrayBuffer());
  assert.match(await xlsxOut.file('xl/sharedStrings.xml').async('string'), /Привет sheet/);
  assert.equal(await xlsxOut.file('xl/worksheets/sheet1.xml').async('string'), sheet);
  assert.deepEqual(Buffer.from(await xlsxOut.file('xl/media/image1.png').async('uint8array')), cover);

  await assert.rejects(
    () => processor.translate(docFile, async () => ''),
    /пустой фрагмент/i,
    'An empty translation must stop export instead of preserving source text silently',
  );

  const rtfPrefix = Buffer.from('{\\\\rtf1\\\\ansi{\\\\info{\\\\title Caf', 'ascii');
  const rtfSuffix = Buffer.from('}} Hello}', 'ascii');
  const rtfBytes = Buffer.concat([rtfPrefix, Buffer.from([0xe9]), rtfSuffix]);
  const rtfFile = new File([rtfBytes], 'sample.rtf');
  const rtfResult = await processor.translate(rtfFile, async value => value === ' Hello' ? ' Привет' : value);
  const rtfOut = Buffer.from(await rtfResult.blob.arrayBuffer());
  assert.equal(rtfOut.includes(0xe9), true, 'Untouched Windows-1252 metadata bytes must remain byte-identical');
  assert.match(rtfOut.toString('ascii'), /\\\\u-\d+\?/u, 'Translated non-ASCII text must be emitted as RTF Unicode escapes');
  assert.equal(rtfResult.filename, 'sample.translated.rtf');

  console.log('DOCX/XLSX package-preservation tests: PASS');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
