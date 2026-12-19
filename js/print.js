import {
  lib,
  newPdf,
  savePdf,
  toBlob,
  bytes,
  release,
  requireThat,
  LIMIT,
  tick,
  zipLib,
  mobile,
} from './core.js';
import { choose } from './fields.js';
export const paper = choose('paper', 'Page size', {
  a4: 'A4 portrait',
  wide: 'A4 landscape',
  letter: 'US Letter',
});
export async function checkPackage(file) {
  const Zip = await zipLib(),
    zip = await Zip.loadAsync(await file.arrayBuffer());
  let total = 0;
  const parts = Object.values(zip.files);
  requireThat(parts.length < 12000, 'The document contains too many parts.');
  for (const p of parts) total += p._data?.uncompressedSize || 0;
  requireThat(total < LIMIT.bytes * 1.5, 'This Office document is too large when uncompressed.');
  return zip;
}
// Parse only in an inert template. Copy text, safe structural elements and embedded raster images.
// No source element, stylesheet, event, link or external resource enters the live document.
export function cleanHtml(html) {
  requireThat(html.length < (mobile ? 17000000 : 65000000), 'This document is too large to lay out.');
  const template = document.createElement('template');
  template.innerHTML = html;
  const allowed = new Set(
    'p br div section article header footer blockquote h1 h2 h3 h4 h5 h6 i em b strong s del u span ol ul li pre code sub sup table thead tbody tfoot tr td th caption hr img'.split(
      ' '
    )
  );
  const skip = new Set(
    'script style iframe frame object embed link video audio math svg canvas title head noscript template'.split(
      ' '
    )
  );
  const root = document.createDocumentFragment();
  let count = 0;
  function copy(source, to, depth) {
    requireThat(depth < 90, 'HTML nesting is too deep.');
    for (const node of source.childNodes) {
      requireThat(++count < 100000, 'There are too many HTML elements.');
      if (node.nodeType === 3) {
        to.append(node.data);
        continue;
      }
      if (node.nodeType !== 1 || skip.has(node.localName)) continue;
      if (!allowed.has(node.localName)) {
        copy(node, to, depth + 1);
        continue;
      }
      const el = document.createElement(node.localName);
      if (el.localName === 'img') {
        const src = node.getAttribute('src') || '';
        if (!/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(src)) continue;
        el.src = src;
      }
      if (['td', 'th'].includes(el.localName)) {
        for (const prop of ['rowSpan', 'colSpan']) el[prop] = Math.min(node[prop] || 1, 100);
      }
      copy(node, el, depth + 1);
      to.append(el);
    }
  }
  copy(template.content, root, 0);
  return root;
}
function breakLines(host) {
  const top = host.getBoundingClientRect().top,
    avoid = [];
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let text;
  while ((text = walker.nextNode())) {
    if (!text.data.trim()) continue;
    range.selectNodeContents(text);
    for (const box of range.getClientRects()) avoid.push([box.top - top, box.bottom - top]);
  }
  for (const el of host.querySelectorAll('img,tr')) {
    const box = el.getBoundingClientRect();
    avoid.push([box.top - top, box.bottom - top]);
  }
  return avoid;
}
export async function printBlocks(job, blocks) {
  const capture = await lib('html2canvas.min.js', 'html2canvas');
  // A temporary about:blank frame cannot always reuse a service worker. Copy only
  // the print rules from the already-loaded stylesheet, without refetching links.
  const css = Array.from(document.styleSheets)
    .filter(
      (sheet) =>
        sheet.href &&
        new URL(sheet.href).pathname === new URL('css/app.css', document.baseURI).pathname &&
        new URL(sheet.href).origin === location.origin
    )
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule) => rule.selectorText?.includes('.print-sheet'))
    .map((rule) => rule.cssText)
    .join('\n');
  const cloneStyle = (doc) => {
    const style = doc.createElement('style');
    style.textContent =
      '*{box-sizing:border-box}body,h1,h2,h3,p{margin:0}h1,h2,h3{line-height:1.25}pre{white-space:pre-wrap}' +
      css;
    doc.head.append(style);
  };
  const pdf = await newPdf();
  const [w, h] =
    job.options.paper === 'letter'
      ? [612, 792]
      : job.options.paper === 'wide'
        ? [842, 595]
        : [595, 842];
  const m = 32,
    width = Math.round((w - 2 * m) * 1.34),
    height = Math.floor(((h - 2 * m) * width) / (w - 2 * m));
  const host = document.createElement('div');
  host.className = 'print-sheet';
  host.setAttribute('aria-hidden', 'true');
  host.inert = true;
  host.style.width = width + 'px';
  host.style.setProperty('--image-height', height - 10 + 'px');
  document.body.append(host);
  let used = 0;
  try {
    for (const [i, block] of blocks.entries()) {
      host.replaceChildren(block);
      await Promise.all(
        [...host.querySelectorAll('img')].map((img) => img.decode().catch(() => img.remove()))
      );
      await document.fonts.ready;
      if (!host.textContent.trim() && !host.querySelector('img')) continue;
      const total = Math.max(1, host.scrollHeight),
        lines = breakLines(host);
      for (let top = 0; top < total; ) {
        job.report('Preparing page ' + (pdf.getPageCount() + 1), (i + top / total) / blocks.length);
        requireThat(pdf.getPageCount() < LIMIT.pages, 'Too many output pages.');
        let end = Math.min(total, top + height);
        if (end < total) {
          for (const [y, b] of lines)
            if (y < end && b > end && y > top + height * 0.55) end = Math.floor(y);
        }
        const tile = await capture(host, {
          backgroundColor: '#fff',
          scale: mobile ? 1.55 : 2,
          x: 0,
          y: top,
          width,
          height: end - top,
          allowTaint: false,
          useCORS: false,
          logging: false,
          removeContainer: true,
          windowWidth: Math.max(1200, width),
          windowHeight: 1150,
          onclone: cloneStyle,
          ignoreElements: (el) =>
            el.tagName === 'LINK' || (el.parentNode === document.body && el !== host),
        });
        try {
          const data = await bytes(await toBlob(tile, 'image/jpeg', 0.94));
          const img = await pdf.embedJpg(data);
          const page = pdf.addPage([w, h]),
            ph = ((end - top) * (w - 2 * m)) / width;
          page.drawImage(img, { x: m, y: h - m - ph, width: w - 2 * m, height: ph });
          requireThat((used += data.length) < LIMIT.bytes, 'Try a shorter document.');
        } finally {
          release(tile);
        }
        top = end;
        await tick();
      }
    }
    requireThat(pdf.getPageCount(), 'No supported content was found in this file.');
    return await savePdf(job.file, 'converted', pdf);
  } finally {
    host.remove();
  }
}
