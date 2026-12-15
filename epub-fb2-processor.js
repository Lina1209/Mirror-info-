/* Mirror-info: preservation-first EPUB / FB2 processor.
 * Requires JSZip. Uses a supplied async translator callback.
 * Translates readable text nodes while leaving markup, attributes, styles,
 * images, fonts, cover references and package metadata untouched.
 */
(function (global) {
  'use strict';

  const XML_MIME = 'application/xml';
  const EPUB_MIME = 'application/epub+zip';

  function parseXml(source, label) {
    const doc = new DOMParser().parseFromString(source, XML_MIME);
    if (doc.querySelector('parsererror')) throw new Error(label + ': некорректный XML.');
    return doc;
  }

  function localName(node) { return (node && node.localName) || ''; }

  const FB2_METADATA = new Set(['first-name','last-name','middle-name','nickname','email','home-page','genre','lang','src-lang','isbn','id','program-used','date','version']);

  function textNodes(root, mode) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        const blocked = parent.closest('script,style,code,pre,svg,math,[translate="no"],.notranslate');
        if (blocked) return NodeFilter.FILTER_REJECT;
        if (mode === 'fb2' && parent.closest(Array.from(FB2_METADATA).join(','))) return NodeFilter.FILTER_REJECT;
        if (mode === 'fb2' && parent.closest('binary')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const out = [];
    while (walker.nextNode()) out.push(walker.currentNode);
    return out;
  }

  const BLOCKS = new Set(['p','h1','h2','h3','h4','h5','h6','li','blockquote','td','th','figcaption','dt','dd','subtitle','title','text-author','annotation','epigraph','cite','v']);
  function distribute(runs, translated) {
    if (runs.length <= 1) return [translated];
    const chars = [...translated], weights = runs.map(run => [...run].length);
    const total = weights.reduce((a,b) => a+b, 0) || 1;
    const out = []; let cursor = 0;
    for (let i=0;i<runs.length;i++) {
      if (i===runs.length-1) { out.push(chars.slice(cursor).join('')); break; }
      if (!weights[i]) { out.push(''); continue; }
      let cut = Math.min(chars.length, cursor + Math.round(weights[i]/total*chars.length));
      if (cut>cursor && cut<chars.length) {
        let snap=-1;
        for(let j=cut;j>=Math.max(cursor,cut-8);j--) if(chars[j]===' '){snap=j;break;}
        if(snap<0) for(let j=cut;j<=Math.min(chars.length,cut+8);j++) if(chars[j]===' '){snap=j;break;}
        if(snap>=0) cut=snap;
      }
      out.push(chars.slice(cursor,cut).join('')); cursor=cut;
    }
    return out;
  }
  function textGroups(root, mode) {
    const groups = new Map(), loose = [];
    for (const node of textNodes(root, mode)) {
      let block = node.parentElement;
      while (block && !BLOCKS.has(localName(block).toLowerCase())) block = block.parentElement;
      if (!block) { loose.push([node]); continue; }
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block).push(node);
    }
    return [...groups.values(), ...loose];
  }
  async function translateXmlDocument(source, translateText, label, mode) {
    const doc = parseXml(source, label);
    const groups = textGroups(doc.documentElement, mode);
    for (const nodes of groups) {
      const original = nodes.map(node => node.nodeValue || '').join('');
      const leading = (original.match(/^\s*/) || [''])[0];
      const trailing = (original.match(/\s*$/) || [''])[0];
      const core = original.slice(leading.length, original.length - trailing.length);
      if (!core || !/\p{L}/u.test(core)) continue;
      const translated = await translateText(core);
      if (typeof translated !== 'string' || !translated.trim()) {
        throw new Error('Переводчик вернул пустой фрагмент в ' + label + '. Экспорт EPUB/FB2 остановлен, чтобы не выдавать неполную книгу за готовую.');
      }
      const value = leading + translated.trim() + trailing;
      const parts = distribute(nodes.map(node => node.nodeValue || ''), value);
      nodes.forEach((node, index) => { node.nodeValue = parts[index] ?? ''; });
    }
    return new XMLSerializer().serializeToString(doc);
  }

  function dirname(path) {
    const i = path.lastIndexOf('/');
    return i < 0 ? '' : path.slice(0, i + 1);
  }

  function resolveZipPath(baseFile, href) {
    const clean = String(href || '').split('#')[0].split('?')[0];
    let decoded;
    try { decoded = decodeURIComponent(clean); } catch (_) { decoded = clean; }
    const joined = decoded.startsWith('/') ? decoded.slice(1) : dirname(baseFile) + decoded;
    const stack = [];
    for (const part of joined.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    return stack.join('/');
  }

  async function getZip() {
    if (global.JSZip) return global.JSZip;
    throw new Error('Для обработки EPUB требуется подключённая библиотека JSZip.');
  }

  async function translateEpub(file, translateText, onProgress) {
    const JSZip = await getZip();
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const containerFile = zip.file('META-INF/container.xml');
    if (!containerFile) throw new Error('В EPUB отсутствует META-INF/container.xml.');
    const container = parseXml(await containerFile.async('text'), 'container.xml');
    const rootfile = Array.from(container.getElementsByTagName('*'))
      .find(n => localName(n) === 'rootfile')?.getAttribute('full-path');
    if (!rootfile || !zip.file(rootfile)) throw new Error('Не найден OPF-файл книги EPUB.');

    const opf = parseXml(await zip.file(rootfile).async('text'), 'OPF');
    const manifest = new Map();
    const spineIds = [];
    for (const node of Array.from(opf.getElementsByTagName('*'))) {
      if (localName(node) === 'item') {
        manifest.set(node.getAttribute('id'), {
          href: node.getAttribute('href'),
          type: node.getAttribute('media-type') || ''
        });
      } else if (localName(node) === 'itemref') {
        spineIds.push(node.getAttribute('idref'));
      }
    }

    const targets = [];
    for (const id of spineIds) {
      const item = manifest.get(id);
      if (!item || !/xhtml|html/i.test(item.type)) continue;
      const path = resolveZipPath(rootfile, item.href);
      if (zip.file(path)) targets.push(path);
    }
    if (!targets.length) throw new Error('В EPUB не найдены XHTML/HTML-разделы для перевода.');

    let done = 0;
    for (const path of targets) {
      const source = await zip.file(path).async('text');
      const translated = await translateXmlDocument(source, translateText, path, 'epub');
      zip.file(path, translated);
      done++;
      if (onProgress) onProgress(done, targets.length, path);
    }

    // Rebuild entry order so EPUB's mimetype is first and stored without compression.
    const out = new JSZip();
    const mimeEntry = zip.file('mimetype');
    const mimeBytes = mimeEntry ? await mimeEntry.async('uint8array') : new TextEncoder().encode(EPUB_MIME);
    out.file('mimetype', mimeBytes, { compression: 'STORE' });
    for (const name of Object.keys(zip.files)) {
      if (name === 'mimetype' || zip.files[name].dir) continue;
      const entry = zip.file(name);
      if (entry) out.file(name, await entry.async('uint8array'));
    }
    const blob = await out.generateAsync({
      type: 'blob',
      mimeType: EPUB_MIME,
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
    return new File([blob], file.name.replace(/\.epub$/i, '') + '-translated.epub', { type: EPUB_MIME });
  }

  async function translateFb2(file, translateText, onProgress) {
    const bytes = await file.arrayBuffer();
    let xml;
    try { xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_) { xml = new TextDecoder('windows-1251').decode(bytes); }
    const doc = parseXml(xml, 'FB2');
    const root = doc.documentElement;
    const groups = textGroups(root, 'fb2');
    let done = 0;
    for (const nodes of groups) {
      const original = nodes.map(node => node.nodeValue || '').join('');
      const leading = (original.match(/^\s*/) || [''])[0];
      const trailing = (original.match(/\s*$/) || [''])[0];
      const core = original.slice(leading.length, original.length - trailing.length);
      if (!core || !/\p{L}/u.test(core)) continue;
      const translated = await translateText(core);
      if (typeof translated !== 'string' || !translated.trim()) {
        throw new Error('Переводчик вернул пустой фрагмент в FB2. Экспорт остановлен, чтобы не выдавать неполную книгу за готовую.');
      }
      const parts = distribute(nodes.map(node => node.nodeValue || ''), leading + translated.trim() + trailing);
      nodes.forEach((node, index) => { node.nodeValue = parts[index] ?? ''; });
      done++;
      if (onProgress && done % 30 === 0) onProgress(done, groups.length);
    }
    const output = new XMLSerializer().serializeToString(doc);
    return new File(['\uFEFF', output], file.name.replace(/\.fb2$/i, '') + '-translated.fb2', {
      type: 'application/x-fictionbook+xml;charset=utf-8'
    });
  }

  global.MirrorDocumentProcessor = Object.freeze({ translateEpub, translateFb2 });
})(window);
