import {
  newPdf,
  withView,
  render,
  flatten,
  savePdf,
  sizeOf,
  pdfResult,
  openPdf,
  clamp,
  canvasFor,
  release,
  toBlob,
  bytes,
  LIMIT,
  tick,
  requireThat,
} from '../core.js';
import { smartPanel, processPDFs, monochrome } from '../compression.js';
import { choose, field, number } from '../fields.js';
import { rewrite } from '../qpdf.js';

const sizes = {
  100: '100 KB',
  200: '200 KB',
  500: '500 KB',
  1000: '1 MB',
  2000: '2 MB',
  5000: '5 MB',
  custom: 'Custom size',
};
export const fields = [
  choose('level', 'Compression', {
    target: 'Target file size',
    manual: 'Manual Settings • rasterize',
    lossless: 'Lossless • keep text and forms',
    balanced: 'Balanced • image pages',
    strong: 'Smallest • image pages',
  }),
  choose('resolution', 'Resolution', { width: 'Custom width', dpi: 'DPI • physical page size' }),
  choose(
    'dpi',
    'DPI',
    { 72: '72 DPI', 96: '96 DPI', 150: '150 DPI', 200: '200 DPI', 300: '300 DPI' },
    '150'
  ),
  choose('tone', 'Color mode', { color: 'Color', gray: 'Grayscale', bw: 'Black & white • 1 bit' }),
  field('threshold', 'Black & white threshold', 'range', 165, { min: 40, max: 240, step: 1 }),
  field('widthPx', 'Custom Width (px)', 'range', 1400, { min: 400, max: 3000, step: 10 }),
  field('jpegPct', 'Image Quality (%)', 'range', 65, { min: 10, max: 100, step: 1 }),
  field('force', 'Allow larger output (force save)', 'checkbox', false),
  field('native', 'If rasterizing is larger, also try Native PDF', 'checkbox', true),
  choose('target', 'Target file size', sizes, '1000'),
  number('custom', 'Custom size (KB)', 750, 1, 1000000),
  field('preserve', 'Preserve text clarity', 'checkbox', true),
  field('auto', 'Auto adjust image quality', 'checkbox', true),
  number('quality', 'Fixed JPEG quality (%)', 75, 15, 98),
  field('strip', 'Remove document metadata (Info & XMP)', 'checkbox', false),
];
export const note =
  'Add PDFs for a batch ZIP. Target size applies to each file and is best effort.';
const human = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + ' MB' : (n / 1000).toFixed(2) + ' KB');
export function setup({ form, file, files, stage, signal, extra }) {
  const control = (k) => form.querySelector('[data-key="' + k + '"]');
  const meta = document.createElement('dl');
  meta.className = 'target-meta';
  meta.innerHTML =
    (files.length > 1
      ? '<dt>Batch · ' +
        files.length +
        ' PDFs</dt><dd>' +
        human(files.reduce((n, f) => n + f.size, 0)) +
        '</dd><dt>First PDF</dt><dd>'
      : '<dt>Original size</dt><dd>') +
    human(file.size) +
    '</dd><dt>Total pages</dt><dd>…</dd>';
  form.prepend(meta);
  stage.ready.then(() => {
    if (!signal.aborted) meta.lastChild.textContent = stage.pdf?.numPages ?? '—';
  });
  const group = document.createElement('fieldset');
  group.className = 'target-grid';
  group.innerHTML =
    '<legend>Target file size</legend>' +
    Object.entries(sizes)
      .map(
        ([key, label]) =>
          '<label><input type="radio" name="target-size" value="' +
          key +
          '" ' +
          (key === '1000' ? 'checked' : '') +
          '>' +
          label +
          '</label>'
      )
      .join('');
  const target = control('target');
  target.parentElement.hidden = true;
  target.parentElement.after(group);
  group.onchange = (e) => {
    target.value = e.target.value;
  };
  const hint = document.createElement('p');
  hint.className = 'note';
  form.append(hint);
  const panel = document.createElement('div');
  panel.className = 'manual-compress';
  panel.innerHTML =
    '<strong>Manual Settings</strong><p class="note">Render pages as images at a custom width or DPI.</p>';
  control('level').parentElement.after(panel);
  for (const key of [
    'resolution',
    'widthPx',
    'dpi',
    'tone',
    'threshold',
    'jpegPct',
    'force',
    'native',
  ]) {
    const c = control(key);
    panel.append(c.parentElement);
    if (c.type === 'range') {
      const out = document.createElement('output');
      c.previousElementSibling.append(out);
      c.oninput = () => (out.textContent = c.value);
      c.oninput();
    }
  }
  function toggle() {
    panel.hidden = control('level').value !== 'manual';
    const dpi = control('resolution').value === 'dpi',
      bw = control('tone').value === 'bw';
    for (const [key, show] of Object.entries({
      widthPx: !dpi,
      dpi,
      threshold: bw,
      jpegPct: !bw,
      native: control('tone').value === 'color',
    }))
      control(key).closest('label').hidden = !show;
    const enabled = control('level').value === 'target';
    group.hidden = !enabled;
    for (const key of ['custom', 'quality', 'preserve', 'auto']) {
      const show =
        enabled &&
        (key !== 'custom' || target.value === 'custom') &&
        (key !== 'quality' || !control('auto').checked);
      control(key).disabled = !show;
      control(key).closest('label').hidden = !show;
    }
    hint.textContent = enabled
      ? (control('preserve').checked
          ? 'Keeps selectable text. Only eligible images are reduced. The target may not be reachable.'
          : 'Image-only output loses text selection, links and interactive forms.') +
        ' 1 KB = 1,000 bytes.'
      : !panel.hidden
        ? 'Image pages lose selectable text, forms and links. Device limits may lower resolution. Enable force save to keep larger conversions.'
        : control('level').value === 'lossless'
          ? 'Keeps selectable text and forms.'
          : 'Pages become images. Links and text selection are lost.';
  }
  form.addEventListener('change', toggle);
  toggle();
  smartPanel({ form, files, signal, extra, stage, fields, run });
}
function eligible(stream) {
  const { PDFName, PDFRawStream } = PDFLib;
  if (!(stream instanceof PDFRawStream)) return;
  const get = (k) => stream.dict.lookup(PDFName.of(k));
  if (
    String(get('Subtype')) !== '/Image' ||
    ['Decode', 'Mask', 'SMask', 'ImageMask', 'SMaskInData', 'Alternates', 'F'].some((k) => get(k))
  )
    return;
  const space = get('ColorSpace');
  let color = String(space);
  if (space instanceof PDFLib.PDFArray && String(space.lookup(0)) === '/ICCBased') {
    const profile = space.lookup(1);
    const channels = Number(profile?.dict?.lookup(PDFName.of('N')));
    if (channels === 3) color = '/DeviceRGB';
    if (channels === 1) color = '/DeviceGray';
  }
  const filter = String(get('Filter')),
    w = +get('Width'),
    h = +get('Height');
  if (
    !['/DeviceRGB', '/DeviceGray'].includes(color) ||
    +get('BitsPerComponent') !== 8 ||
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w < 16 ||
    h < 16 ||
    w * h > LIMIT.pixels * 4 ||
    stream.contents.length < 1800
  )
    return;
  if (filter === '/DCTDecode' && !get('DecodeParms')) return { w, h, jpeg: true };
  if (filter === '/FlateDecode' && !get('DecodeParms') && w * h <= LIMIT.pixels)
    return { w, h, gray: color === '/DeviceGray' };
}
async function decode({ w, h, jpeg, gray, stream }) {
  if (jpeg) {
    const bitmap = await createImageBitmap(new Blob([stream.contents], { type: 'image/jpeg' }), {
      imageOrientation: 'none',
    });
    if (bitmap.width !== w || bitmap.height !== h) {
      bitmap.close();
      throw Error('Unexpected image size');
    }
    return bitmap;
  }
  const n = w * h * (gray ? 1 : 3),
    raw = PDFLib.decodePDFRawStream(stream).getBytes(n + 1);
  if (raw.length !== n) throw Error('Unexpected pixels');
  const rgba = new Uint8ClampedArray(4 * w * h);
  for (let i = 0, j = 0; i < rgba.length; i += 4) {
    rgba[i] = raw[j++];
    rgba[i + 1] = gray ? rgba[i] : raw[j++];
    rgba[i + 2] = gray ? rgba[i] : raw[j++];
    rgba[i + 3] = 255;
  }
  return createImageBitmap(new ImageData(rgba, w, h));
}
// Bound encoding work per image. Reduce dimensions only when JPEG quality alone is insufficient.
async function encode(img, goal, options, signal) {
  let factor = 1,
    q = options.auto === false ? options.quality / 100 : 0.9,
    best,
    upper;
  const maxFactor = Math.min(
    1,
    LIMIT.side / Math.max(img.width, img.height),
    Math.sqrt(LIMIT.pixels / (img.width * img.height))
  );
  factor = maxFactor;
  for (let attempt = 0; attempt < 8; attempt++) {
    signal?.throwIfAborted();
    const c = canvasFor(img.width, img.height, factor);
    try {
      const ctx = c.getContext('2d', { alpha: false });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const blob = await toBlob(c, 'image/jpeg', q);
      const sample = { blob, w: c.width, h: c.height, q, factor };
      if (blob.size <= goal) {
        if (!best || best.blob.size > goal || blob.size > best.blob.size) best = sample;
        if (!upper || blob.size >= goal * 0.93) break;
      } else {
        if (!best || blob.size < best.blob.size) best = sample;
        upper = sample;
      }
      // Refine a successful fit towards the last higher quality that exceeded the limit.
      if (best.blob.size <= goal) {
        if (
          Math.abs(upper.q - best.q) < 0.015 &&
          Math.abs(upper.factor - best.factor) * Math.max(img.width, img.height) < 4
        )
          break;
        factor = (best.factor + upper.factor) / 2;
        q = (best.q + upper.q) / 2;
      } else if (options.auto !== false && q > 0.5)
        q = Math.max(0.5, q * clamp(Math.sqrt(goal / blob.size), 0.56, 0.85));
      else {
        if (Math.max(c.width, c.height) <= 180) break;
        factor = Math.max(
          160 / Math.max(img.width, img.height),
          factor * clamp(0.98 * Math.sqrt(goal / blob.size), 0.27, 0.89)
        );
      }
    } finally {
      release(c);
    }
  }
  return best;
}
async function preserve(job, source, limit, consider) {
  const doc = await openPdf(source),
    items = [],
    ctx = doc.context;
  const maskRefs = new Set();
  for (const [, obj] of ctx.enumerateIndirectObjects())
    if (obj instanceof PDFLib.PDFRawStream)
      for (const k of ['SMask', 'Mask']) maskRefs.add(String(obj.dict.get(PDFLib.PDFName.of(k))));
  for (const [ref, stream] of ctx.enumerateIndirectObjects()) {
    if (maskRefs.has(String(ref))) continue;
    let info;
    try {
      info = eligible(stream);
    } catch {
      continue;
    }
    if (info) items.push({ ...info, ref, stream });
  }
  if (!items.length) return;
  const total = items.reduce((s, i) => s + i.stream.contents.length, 0);
  let budget = Math.max(0, limit - Math.max(0, source.size - total) - 1024);
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const [i, item] of items.entries()) {
      job.report(
        'Optimizing image ' + (i + 1) + ' of ' + items.length,
        0.25 + (0.7 * (pass + i / items.length)) / 2
      );
      const goal = Math.max(800, (budget * item.stream.contents.length) / total);
      let img;
      try {
        img = await decode(item);
        const result = await encode(img, goal, job.options, job.signal);
        if (result.blob.size + 50 >= ctx.lookup(item.ref).contents.length) continue;
        const next = ctx.stream(await bytes(result.blob), {
          Type: 'XObject',
          Subtype: 'Image',
          Width: result.w,
          Height: result.h,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
          Filter: 'DCTDecode',
        });
        for (const key of ['Interpolate', 'Intent', 'OC', 'StructParent', 'Metadata']) {
          const name = PDFLib.PDFName.of(key),
            value = item.stream.dict.get(name);
          if (value) next.dict.set(name, value);
        }
        ctx.assign(item.ref, next);
        changed = true;
      } catch (e) {
        if (e.name === 'AbortError') throw e;
      } finally {
        img?.close();
      }
      await tick();
    }
    if (!changed) break;
    const out = await savePdf(job.file, 'compressed', doc);
    if (consider(out)) return;
    budget = Math.max(0, budget - (out.blob.size - limit) * 1.12);
  }
}
async function target(job) {
  const { options: o, file } = job;
  const kb = Number(o.target === 'custom' ? o.custom : (o.target ?? 1000));
  requireThat(Number.isInteger(kb) && kb >= 1 && kb <= 1000000, 'Enter a whole number of KB.');
  requireThat(
    o.auto !== false || (o.quality >= 15 && o.quality <= 98),
    'Choose JPEG quality from 15 to 98%.'
  );
  const limit = kb * 1000;
  let best = pdfResult(file, 'compressed', file),
    kind = 'Original retained.';
  function consider(out, method = 'Selectable text retained.') {
    if (out.blob.size < best.blob.size) {
      best = out;
      kind = method;
    }
    return best.blob.size <= limit;
  }
  if (file.size > limit) {
    try {
      consider(await rewrite(job, 'compress', 'compressed'), 'Lossless compression.');
    } catch (e) {
      if (e.name === 'AbortError') throw e;
    }
    job.signal?.throwIfAborted();
    if (best.blob.size > limit) {
      if (o.preserve !== false) await preserve(job, best.blob, limit, consider);
      else {
        let scale = 1.85,
          q = o.auto === false ? o.quality / 100 : 0.86;
        for (let i = 0; i < 5; i++) {
          const pdf = await flatten(
            {
              ...job,
              report: (text, p) =>
                job.report('Pass ' + (i + 1) + ' · ' + text, 0.24 + (0.75 * (i + p)) / 5),
            },
            { scale, quality: q }
          );
          const out = await savePdf(file, 'compressed', pdf);
          if (consider(out, 'Image-only PDF. Check readability before uploading.')) break;
          if (scale <= 0.35) break;
          const ratio = limit / out.blob.size;
          scale = Math.max(0.35, scale * clamp(Math.sqrt(ratio), 0.42, 0.9));
          if (o.auto !== false) q = Math.max(0.35, q * 0.79);
        }
      }
    }
  }
  best.displaySize = human(best.blob.size);
  best.message =
    (file.size <= limit
      ? 'Already within target.'
      : best.blob.size <= limit
        ? 'Target met.'
        : 'Target not reached. Best result found.') +
    ' ' +
    human(file.size) +
    ' → ' +
    human(best.blob.size) +
    ' (' +
    best.blob.size.toLocaleString('en-US') +
    ' bytes). Limit ' +
    kb.toLocaleString('en-US') +
    ' KB. ' +
    kind;
  return best;
}
export function run(job) {
  return processPDFs(job, compressOne);
}
async function compressOne(job) {
  const level = job.options.level;
  if (level === 'manual') return manual(job);
  if (level === 'target') return target(job);
  const out =
    level === 'lossless'
      ? await rewrite(job, 'compress', 'compressed')
      : await savePdf(
          job.file,
          'compressed',
          await flatten(
            job,
            level === 'strong' ? { quality: 0.52, scale: 1.12 } : { quality: 0.76, scale: 1.75 }
          )
        );
  const delta = job.file.size - out.blob.size;
  if (delta <= 0) {
    out.blob = job.file.slice(0, job.file.size, 'application/pdf');
    out.message = 'This setting did not reduce the file. The download preserves your original.';
  } else
    out.message =
      'Saved ' + sizeOf(delta) + ' (' + Math.round((100 * delta) / job.file.size) + '%).';
  return out;
}

async function manual(job) {
  const { file, options: o } = job;
  const width = Number(o.widthPx),
    quality = Number(o.jpegPct);
  requireThat(
    Number.isInteger(width) && width >= 400 && width <= 3000 && quality >= 10 && quality <= 100,
    'Check width and JPEG quality.'
  );
  const dpi = o.resolution === 'dpi' ? Number(o.dpi) : 0;
  if (o.resolution === 'dpi')
    requireThat([72, 96, 150, 200, 300].includes(dpi), 'Choose a supported DPI.');
  const tone = o.tone || 'color';
  const out = await newPdf();
  let used = 0,
    capped = false;
  await withView(file, async (pdf) => {
    requireThat(pdf.numPages <= LIMIT.pages, 'Split this document into smaller batches.');
    for (let n = 1; n <= pdf.numPages; n++) {
      job.report('Rasterizing ' + n + ' / ' + pdf.numPages, (n - 1) / pdf.numPages);
      const p = await pdf.getPage(n),
        v = p.getViewport({ scale: 1 });
      const scale = dpi ? dpi / 72 : width / v.width;
      const { canvas } = await render(p, scale + 0.000001);
      try {
        capped ||= canvas.width + 1 < v.width * scale;
        if (tone !== 'color') {
          used += await monochrome(out, canvas, v, o);
          requireThat(used < LIMIT.bytes, 'Reduce the resolution.');
          await tick();
          continue;
        }
        const data = await bytes(await toBlob(canvas, 'image/jpeg', quality / 100));
        requireThat(
          (used += data.length) < LIMIT.bytes,
          'Reduce width or quality for this document.'
        );
        const image = await out.embedJpg(data);
        out.addPage([v.width, v.height]).drawImage(image, { width: v.width, height: v.height });
      } finally {
        release(canvas);
        p.cleanup();
      }
      await tick();
    }
  });
  let result = await savePdf(file, 'compressed', out);
  const rendered = result.blob.size;
  let method =
    'Rasterized at ' +
    (dpi ? dpi + ' DPI' : width + ' px') +
    (tone === 'bw'
      ? ' · Black & white.'
      : (tone === 'gray' ? ' · Grayscale' : '') + ' · ' + quality + '% JPEG quality.') +
    (capped ? ' Device size caps applied.' : '');
  if (rendered > file.size && o.native && tone === 'color') {
    try {
      const native = await rewrite(job, 'compress', 'compressed');
      if (native.blob.size < rendered) {
        result = native;
        method = 'Native PDF was smaller than the rasterized copy. ' + (native.message || '');
      }
    } catch (e) {
      if (job.signal.aborted) throw e;
      method += ' Native compression unavailable.';
    }
  }
  if (result.blob.size >= file.size && !o.force) {
    result = pdfResult(file, 'original', file);
    method = 'No smaller result. Original retained.';
  }
  result.displaySize = human(result.blob.size);
  result.message =
    method +
    ' ' +
    human(file.size) +
    ' → ' +
    result.displaySize +
    ' (' +
    result.blob.size.toLocaleString('en-US') +
    ' bytes).';
  return result;
}
