// Shared runtime. Document bytes stay in the tab and disposable local workers.
export const ROOT = new URL('../', import.meta.url);
export const url = (path) => new URL(path, ROOT).href;
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = (data) =>
  String(data ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c]
  );
export const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const sizeOf = (n) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB';
export const base = (file) =>
  file.name
    .replace(/\.[^.]+$/, '')
    .replace(/[\/\\:*?"<>|\x00-\x1f]/g, '_')
    .slice(0, 110) || 'document';
export const mobile =
  matchMedia('(max-width: 760px), (pointer: coarse)').matches || navigator.deviceMemory <= 4;
export const LIMIT = {
  pixels: mobile ? 3200000 : 9000000,
  side: mobile ? 3072 : 5600,
  bytes: (mobile ? 70 : 260) * 1048576,
  pages: mobile ? 350 : 1600,
};
const prefix = 'pdfstudio.' + ROOT.pathname + '.';
export const LOCAL = {
  get(key, fallback = null) {
    try {
      return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(prefix + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
};
export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
export function checkFiles(files) {
  requireThat(files.length, 'Choose a file first.');
  requireThat(
    files.every((f) => f.size),
    'An input file is empty. Choose a different file.'
  );
  requireThat(
    files.reduce((n, f) => n + f.size, 0) <= LIMIT.bytes,
    'The selection exceeds the ' + sizeOf(LIMIT.bytes) + ' memory guard. Work in smaller batches.'
  );
}
export function parseRanges(input, total) {
  const value = String(input ?? '').trim();
  if (!value || value.toLowerCase() === 'all') return Array.from({ length: total }, (_, i) => i);
  const indexes = [];
  for (const token of value.split(',')) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(token.trim());
    requireThat(m, 'Enter page numbers or ranges, such as 1, 3-5.');
    const a = +m[1],
      b = +(m[2] || a);
    requireThat(
      a >= 1 && a <= total && b >= 1 && b <= total,
      'Page numbers must be between 1 and ' + total + '.'
    );
    requireThat(
      indexes.length + Math.abs(a - b) < Math.max(total * 2, 5000),
      'This page list is too long.'
    );
    for (let i = a; ; i += a > b ? -1 : 1) {
      indexes.push(i - 1);
      if (i === b) break;
    }
  }
  return indexes;
}
export function rgbOf(hex) {
  return PDFLib.rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
}
const scripts = new Map();
export function lib(path, globalName) {
  if (globalThis[globalName]) return Promise.resolve(globalThis[globalName]);
  if (!scripts.has(path)) {
    scripts.set(
      path,
      new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url('lib/' + path);
        script.onload = () =>
          globalThis[globalName] ? resolve(globalThis[globalName]) : script.onerror();
        script.onerror = () => {
          scripts.delete(path);
          reject(
            new Error('Could not load ' + path + '. Connect once to cache this tool, then retry.')
          );
        };
        document.head.append(script);
      })
    );
  }
  return scripts.get(path);
}
export const pdfLib = () => lib('pdf-lib.min.js', 'PDFLib');
export const zipLib = () => lib('jszip.min.js', 'JSZip');
export const bytes = async (file) => new Uint8Array(await file.arrayBuffer());
export async function openPdf(file) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.load(await bytes(file), { updateMetadata: false });
  requireThat(pdf.getPageCount(), 'The PDF is empty.');
  return pdf;
}
export async function newPdf() {
  const { PDFDocument } = await pdfLib();
  return PDFDocument.create({ updateMetadata: false });
}
let sparePreview;
async function previewEngine() {
  const engine = await import('../lib/pdfjs/pdf.min.js');
  engine.GlobalWorkerOptions.workerSrc = url('lib/pdfjs/pdf.worker.min.js');
  return engine;
}
// A single unused worker, retired if no file is chosen. Never reuse user data.
export function primePreview() {
  if (sparePreview || navigator.connection?.saveData) return;
  previewEngine().then(engine => {
    if (sparePreview) return;
    const worker = new engine.PDFWorker();
    const expire = () => {
      if (sparePreview?.worker !== worker) return;
      clearTimeout(sparePreview.timer);
      sparePreview = null;
      worker.destroy();
    };
    sparePreview = { worker, timer: setTimeout(expire, 45000) };
    worker.promise.catch(expire);
  }).catch(() => {});
}
export async function viewPdf(file, password) {
  const [engine, data] = await Promise.all([previewEngine(), bytes(file)]);
  const worker = sparePreview?.worker;
  clearTimeout(sparePreview?.timer);
  sparePreview = null;
  let task;
  try {
    task = engine.getDocument({
      data, worker,
      password,
      cMapUrl: url('lib/pdfjs/cmaps/'),
      cMapPacked: true,
      standardFontDataUrl: url('lib/pdfjs/standard_fonts/'),
      isEvalSupported: false,
      stopAtErrors: true,
      useSystemFonts: false,
      enableXfa: false,
      canvasMaxAreaInBytes: LIMIT.pixels * 4,
      maxImageSize: mobile ? 24000000 : 64000000,
      verbosity: 0,
    });
    const doc = await task.promise;
    // PDF.js leaves a caller-provided worker alive after document shutdown.
    if (worker) {
      const destroy = doc.destroy.bind(doc);
      let closing;
      doc.destroy = () => closing ??= destroy().finally(() => worker.destroy());
    }
    return doc;
  } catch (e) {
    try { await task?.destroy(); } finally { worker?.destroy(); }
    throw e;
  }
}
export async function withView(file, fn) {
  const pdf = await viewPdf(file);
  try {
    return await fn(pdf);
  } finally {
    await pdf.destroy();
  }
}
export const result = (file, suffix, ext, data, type, extra = {}) => ({
  name: base(file) + '-' + suffix + '.' + ext,
  blob: new Blob([data], { type }),
  ...extra,
});
export const pdfResult = (file, suffix, data, extra) =>
  result(file, suffix, 'pdf', data, 'application/pdf', extra);
export const savePdf = async (file, suffix, pdf, extra) =>
  pdfResult(file, suffix, await pdf.save(), extra);
export const textResult = (file, suffix, text, ext = 'txt', message = '') =>
  result(
    file,
    suffix,
    ext,
    text,
    ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    { text, message }
  );
export function outputFile(out) {
  return new File([out.blob], out.name, { type: out.blob.type });
}
export function download(out) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(out.blob);
  link.download = out.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export function canvasFor(w, h, scale = 1, pixelCap = LIMIT.pixels) {
  requireThat(w > 0 && h > 0 && isFinite(w + h), 'This page has invalid dimensions.');
  const factor = Math.min(scale, LIMIT.side / Math.max(w, h), Math.sqrt(pixelCap / (w * h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(w * factor));
  canvas.height = Math.max(1, Math.floor(h * factor));
  return canvas;
}
export function release(canvas) {
  if (canvas) {
    canvas.width = canvas.height = 1;
    canvas.remove();
  }
}
export const toBlob = (canvas, type = 'image/png', quality = 0.92) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image memory exhausted. Lower the resolution.'))),
      type,
      quality
    )
  );
export async function render(page, scale = 1.7, cap = LIMIT.pixels) {
  const view = page.getViewport({ scale: 1 });
  const canvas = canvasFor(view.width, view.height, scale, cap);
  const viewport = page.getViewport({ scale: canvas.width / view.width });
  try {
    await page.render({
      canvasContext: canvas.getContext('2d', { alpha: false }),
      viewport,
      transform: [1, 0, 0, canvas.height / viewport.height, 0, 0],
      background: 'white',
    }).promise;
    return { canvas, view };
  } catch (e) {
    release(canvas);
    throw e;
  }
}
export async function addPicture(pdf, canvas, w, h, quality = 0.9) {
  const lossless = quality === 1;
  const data = await bytes(await toBlob(canvas, lossless ? 'image/png' : 'image/jpeg', quality));
  const image = lossless ? await pdf.embedPng(data) : await pdf.embedJpg(data);
  const page = pdf.addPage([w, h]);
  page.drawImage(image, { x: 0, y: 0, width: w, height: h });
  return { page, length: data.length };
}
export async function eachPage(job, fn, { scale = 1.8, range = job.options.pages } = {}) {
  await withView(job.file, async (pdf) => {
    const indices = parseRanges(range, pdf.numPages);
    requireThat(
      indices.length <= LIMIT.pages,
      'Choose a smaller page range for this image-based operation.'
    );
    for (const [i, index] of indices.entries()) {
      job.report('Rendering page ' + (index + 1), i / indices.length);
      const page = await pdf.getPage(index + 1);
      const { canvas, view } = await render(page, scale);
      try {
        await fn({ view, canvas, index, page, i, total: indices.length });
      } finally {
        release(canvas);
        page.cleanup();
      }
      await tick();
    }
  });
}
export async function flatten(job, { scale, quality = 0.9, paint, after } = {}) {
  const out = await newPdf();
  let used = 0;
  await eachPage(
    job,
    async (info) => {
      if (paint) await paint(info);
      const { page, length } = await addPicture(
        out,
        info.canvas,
        info.view.width,
        info.view.height,
        quality
      );
      used += length;
      requireThat(
        used <= LIMIT.bytes,
        'Output would exceed the memory guard. Try fewer pages or lower resolution.'
      );
      if (after) await after(info, page, out);
    },
    { scale }
  );
  return out;
}
export function origin(view) {
  const [x, y] = view.convertToPdfPoint(0, view.height);
  return { x, y, rotate: PDFLib.degrees(view.rotation) };
}
export async function overlay(page, pdf, view, paint) {
  const canvas = canvasFor(view.width, view.height, 2.5);
  try {
    await paint(canvas);
    const img = await pdf.embedPng(await bytes(await toBlob(canvas)));
    page.drawImage(img, { ...origin(view), width: view.width, height: view.height });
  } finally {
    release(canvas);
  }
}
export async function applyLayers(job, suffix, paint, indices) {
  const pdf = await openPdf(job.file);
  const selected = [...new Set(indices ?? parseRanges(job.options.pages, pdf.getPageCount()))];
  await withView(job.file, async (viewer) => {
    for (const [i, index] of selected.entries()) {
      job.report('Updating page ' + (index + 1), i / selected.length);
      const page = await viewer.getPage(index + 1);
      const view = page.getViewport({ scale: 1 });
      await overlay(pdf.getPage(index), pdf, view, (canvas) =>
        paint(canvas, view, index, i, selected.length)
      );
      page.cleanup();
    }
  });
  return savePdf(job.file, suffix, pdf);
}
export function errorText(error) {
  const msg = error?.message || String(error);
  if (/exceeded maximum allowed size/i.test(msg))
    return 'A page image exceeds this device’s safe decoding limit. Try a lower-resolution copy or a desktop browser.';
  if (/encrypted|password/i.test(msg) && !/confirm|wrong|enter|characters|match|bytes/i.test(msg))
    return 'This PDF may be locked. Use Unlock PDF with the correct password first.';
  if (/dynamically imported|Failed to fetch|module script/i.test(msg))
    return 'This tool is unavailable offline. Reconnect once and reload to cache its files.';
  return msg;
}
export async function imageCanvas(file, maxSide = 2500) {
  requireThat(
    /\.(jpe?g|png|webp)$/i.test(file.name) || /^image\/(jpeg|png|webp)$/.test(file.type),
    'Choose a JPG, PNG or WebP image.'
  );
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const c = canvasFor(
      image.width,
      image.height,
      Math.min(1, maxSide / Math.max(image.width, image.height))
    );
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(image, 0, 0, c.width, c.height);
    return c;
  } finally {
    image.close();
  }
}
