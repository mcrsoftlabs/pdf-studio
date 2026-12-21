import { targetBytes, clean, inspect, describe, warning } from '../compression-pro.js';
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
  50: '50 KB',
  150: '150 KB',
  250: '250 KB',
  300: '300 KB',
  750: '750 KB',
  1500: '1.5 MB',
  10000: '10 MB',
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
    scan: 'Scan cleanup • image pages',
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
  choose('unit', 'Custom unit', { kb: 'KB', mb: 'MB' }),
  number('custom', 'Custom size', 750, 0.001, 1000000),
  field('preserve', 'Preserve text clarity', 'checkbox', true),
  field('auto', 'Auto adjust image quality', 'checkbox', true),
  number('quality', 'Fixed JPEG quality (%)', 75, 15, 98),
  field('cleanup', 'Clean scanned pages', 'checkbox', false),
  choose(
    'scanTone',
    'Scan color',
    { color: 'Color', gray: 'Grayscale', bw: 'Black & white' },
    'gray'
  ),
  field('cutoff', 'Black & white threshold', 'range', 165, { min: 40, max: 240, step: 1 }),
  field('ink', 'Keep colored ink • seals and signatures', 'checkbox', true),
  field('shadows', 'Reduce shadows', 'checkbox', true),
  field('whiten', 'Whiten background', 'checkbox', true),
  field('noise', 'Reduce noise', 'checkbox', true),
  field('sharp', 'Sharpen text', 'checkbox', true),
  field('space', 'Simplify near-white blank areas', 'checkbox', true),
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
  const status = document.createElement('div');
  status.className = 'cp-info';
  status.setAttribute('role', 'status');
  meta.after(status);
  status.textContent = 'Checking document type and signatures…';
  (async () => {
    // Let the first page paint before starting batch inspection.
    await stage.ready;
    for (const f of files) {
      if (signal.aborted) return;
      const line = document.createElement('p');
      const prefix = files.length > 1 ? f.name + ' · ' : '';
      try {
        const info = await inspect(f, signal, f === file && !stage.failed ? stage.pdf : null);
        line.textContent = prefix + describe(info);
        if (info.signed) {
          line.className = 'warning';
          line.textContent = prefix + warning + ' ' + describe(info);
        }
      } catch {
        line.textContent = prefix + 'Could not analyze this file.';
      }
      if (f === files[0]) status.replaceChildren();
      status.append(line);
    }
  })();
  control('custom').step = 'any';
  control('unit').addEventListener('change', () => {
    const c = control('custom');
    if (c.value)
      c.value = Number(
        (Number(c.value) * (control('unit').value === 'mb' ? 0.001 : 1000)).toFixed(6)
      );
  });
  const options = document.createElement('div');
  options.className = 'cp-clean';
  control('strip').parentElement.before(options);
  for (const k of ['scanTone', 'cutoff', 'ink', 'shadows', 'whiten', 'noise', 'sharp', 'space'])
    options.append(control(k).parentElement);
  const cutoff = control('cutoff'),
    reading = document.createElement('output');
  cutoff.previousElementSibling.append(reading);
  cutoff.oninput = () => (reading.textContent = ' · ' + cutoff.value);
  cutoff.oninput();
  const caution = document.createElement('small');
  caution.textContent =
    'Color retention uses a saturation estimate. Check faint writing, stamps and photos in the preview. Page margins stay unchanged.';
  options.append(caution);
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
    const scan = control('level').value === 'scan';
    panel.hidden = !scan && control('level').value !== 'manual';
    panel.querySelector('strong').textContent = scan ? 'Scan resolution' : 'Manual Settings';
    control('tone').parentElement.hidden = scan;
    const dpi = control('resolution').value === 'dpi',
      bw = control('tone').value === 'bw';
    for (const [key, show] of Object.entries({
      widthPx: !dpi,
      dpi,
      threshold: !scan && bw,
      jpegPct: scan ? control('scanTone').value !== 'bw' || control('ink').checked : !bw,
      native: !scan && control('tone').value === 'color',
    }))
      control(key).closest('label').hidden = !show;
    const enabled = control('level').value === 'target';
    group.hidden = !enabled;
    const canClean = enabled && !control('preserve').checked;
    control('cleanup').parentElement.hidden = !canClean;
    options.hidden = !(scan || (canClean && control('cleanup').checked));
    control('cutoff').parentElement.hidden = control('scanTone').value !== 'bw';
    control('ink').parentElement.hidden = control('scanTone').value === 'color';
    control('custom').min = control('unit').value === 'mb' ? '.001' : '1';
    control('custom').max = control('unit').value === 'mb' ? '1000' : '1000000';
    control('unit').parentElement.hidden = !enabled || target.value !== 'custom';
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
  for (let attempt = 0; attempt < 10; attempt++) {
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
        if (!upper || blob.size >= goal * 0.975) break;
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
  let budget = Math.max(0, limit - Math.max(0, source.size - total) - 480);
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const [i, item] of items.entries()) {
      job.report(
        'Optimizing image ' + (i + 1) + ' of ' + items.length,
        0.25 + (0.7 * (pass + i / items.length)) / 3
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
  const kb = targetBytes(o) / 1000;
  requireThat(
    o.auto !== false || (o.quality >= 15 && o.quality <= 98),
    'Choose JPEG quality from 15 to 98%.'
  );
  const limit = targetBytes(o);
  let best = pdfResult(file, 'compressed', file),
    kind = 'Original retained.';
  function consider(out, method = 'Optimized embedded images without rasterizing pages.') {
    if (out.blob.size < best.blob.size) {
      best = out;
      kind = method;
    }
    return best.blob.size <= limit;
  }
  const cleanup = o.preserve === false && o.cleanup;
  if (cleanup) {
    const cleaned = await rasterTarget(job, limit);
    if (cleaned.blob.size < file.size) {
      best = cleaned;
      kind = 'Cleaned image pages. Text selection and links are lost.';
    } else
      kind =
        'Cleanup would increase size. Original retained. Use Scan cleanup with force save for a larger copy.';
  } else if (file.size > limit) {
    try {
      consider(await rewrite(job, 'compress', 'compressed'), 'Lossless compression.');
    } catch (e) {
      if (e.name === 'AbortError') throw e;
    }
    job.signal?.throwIfAborted();
    if (best.blob.size > limit) {
      if (o.preserve !== false) {
        await preserve(job, best.blob, limit, consider);
      } else {
        consider(
          await rasterTarget(job, limit),
          'Image-only PDF. Check readability before uploading.'
        );
      }
    }
  }
  best.displaySize = human(best.blob.size);
  best.message =
    (!cleanup && file.size <= limit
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
  if (level === 'manual' || level === 'scan') return manual(job);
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
  if (level === 'balanced' || level === 'strong')
    out.dpi = (level === 'strong' ? '81' : '126') + ' DPI nominal · device caps apply';
  const delta = job.file.size - out.blob.size;
  if (delta <= 0) {
    delete out.dpi;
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
  const scan = o.level === 'scan';
  const tone = scan ? (o.scanTone === 'bw' && !o.ink ? 'bw' : 'color') : o.tone || 'color';
  let low = Infinity,
    high = 0;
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
        const actual = Math.round((canvas.width * 72) / v.width);
        low = Math.min(low, actual);
        high = Math.max(high, actual);
        if (scan) await clean(canvas, o, job.signal);
        capped ||= canvas.width + 1 < v.width * scale;
        if (tone !== 'color') {
          used += await monochrome(out, canvas, v, scan ? { ...o, tone, threshold: 128 } : o);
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
  result.dpi = (low === high ? low : low + '–' + high) + ' DPI';
  const rendered = result.blob.size;
  let method =
    'Rasterized at ' +
    (dpi ? dpi + ' DPI' : width + ' px') +
    (tone === 'bw'
      ? ' · Black & white.'
      : (tone === 'gray' ? ' · Grayscale' : '') + ' · ' + quality + '% JPEG quality.') +
    (capped ? ' Device size caps applied.' : '');
  if (!scan && rendered > file.size && o.native && tone === 'color') {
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
  if (scan && result.dpi) method = 'Scan cleanup · ' + o.scanTone + ' · ' + result.dpi + '.';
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

// Search a bounded scale/quality interval. Each attempt starts with the original pages.
// Keep the highest fidelity candidate that fits, or the smallest one if none fit.
async function rasterTarget(job, limit) {
  const { file, options: o, signal } = job;
  const { pages } = await inspect(file, signal);
  const attempts = pages > 40 ? 4 : pages > 10 ? 6 : 8;
  let lo = 0,
    hi = 1,
    t = clamp(Math.sqrt(limit / pages / 240000), 0.2, 1),
    fit,
    smallest;
  for (let pass = 0; pass < attempts; pass++) {
    signal.throwIfAborted();
    const dpi = Math.round(45 + t * 195);
    const quality = o.auto === false ? o.quality : Math.round(32 + t * 60);
    const candidate = await renderTrial(job, dpi, quality, pass, attempts);
    if (!smallest || candidate.blob.size < smallest.blob.size) smallest = candidate;
    const ratio = candidate.blob.size / limit;
    if (ratio <= 1) {
      fit = candidate;
      lo = t;
      if (ratio >= 0.97 || t === 1) break;
      if (hi === 1 && pass === 0) t = 1;
      else t = (lo + hi) / 2;
    } else {
      hi = t;
      if (t === 0) break;
      if (!fit && (pass === attempts - 2 || t < 0.035)) t = 0;
      else
        t = fit
          ? (lo + hi) / 2
          : Math.min(t * 0.91, Math.max(0, (dpi / Math.sqrt(ratio) - 45) / 195));
    }
  }
  return fit || smallest;
}
async function renderTrial(job, dpi, quality, pass, count) {
  const { file, options: o, signal } = job;
  const doc = await newPdf();
  let used = 0,
    min = Infinity,
    max = 0;
  await withView(file, async (pdf) => {
    requireThat(pdf.numPages <= LIMIT.pages, 'Select fewer pages.');
    for (let i = 1; i <= pdf.numPages; i++) {
      signal.throwIfAborted();
      job.report(
        'Pass ' + (pass + 1) + ' · ' + dpi + ' DPI · page ' + i + ' / ' + pdf.numPages,
        0.24 + (0.7 * (pass + (i - 1) / pdf.numPages)) / count
      );
      const page = await pdf.getPage(i);
      const { canvas, view } = await render(page, dpi / 72);
      try {
        const actual = Math.round((canvas.width * 72) / view.width);
        min = Math.min(min, actual);
        max = Math.max(max, actual);
        if (o.cleanup) await clean(canvas, o, signal);
        if (o.cleanup && o.scanTone === 'bw' && !o.ink) {
          used += await monochrome(doc, canvas, view, { tone: 'bw', threshold: 128 });
        } else {
          const b = await toBlob(canvas, 'image/jpeg', quality / 100);
          used += b.size;
          const image = await doc.embedJpg(await bytes(b));
          doc
            .addPage([view.width, view.height])
            .drawImage(image, { width: view.width, height: view.height });
        }
        requireThat(used < LIMIT.bytes, 'Reduce resolution or split this document.');
      } finally {
        release(canvas);
        page.cleanup();
      }
      await tick();
    }
  });
  return savePdf(file, 'compressed', doc, { dpi: (min === max ? min : min + '–' + max) + ' DPI' });
}
