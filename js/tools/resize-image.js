import { base, LIMIT, mobile, release, toBlob, requireThat, tick } from '../core.js';
import { listFiles, execute, state } from '../ui.js';
import { byId } from '../catalog.js';

export const note =
  'Choose one JPG, PNG or WebP. Set dimensions in pixels, cm, mm, inches or percent, choose print DPI and an optional file size limit. Processing stays on this device.';
const size = (n) => n.toLocaleString('en-US') + ' bytes · ' + (n / 1000).toFixed(2) + ' KB';

// Only tag newly encoded images. Never copy location or other source metadata.
// Count the final container bytes when testing the upload limit.
async function density(blob, dpi, w, h) {
  const type = blob.type;
  const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  const tag = (i) => String.fromCharCode(...head.subarray(i, i + 4));
  if (type === 'image/jpeg') {
    const jfif = new Uint8Array([
      255,
      224,
      0,
      16,
      74,
      70,
      73,
      70,
      0,
      1,
      2,
      1,
      dpi >> 8,
      dpi & 255,
      dpi >> 8,
      dpi & 255,
      0,
      0,
    ]);
    const end =
      head[2] === 255 && head[3] === 224 && tag(6) === 'JFIF' ? 4 + head[4] * 256 + head[5] : 2;
    return new Blob([blob.slice(0, 2), jfif, blob.slice(end)], { type });
  }
  if (type === 'image/png') {
    const chunk = new Uint8Array(21),
      dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9);
    chunk.set([112, 72, 89, 115], 4);
    dv.setUint32(8, Math.round(dpi / 0.0254));
    dv.setUint32(12, Math.round(dpi / 0.0254));
    chunk[16] = 1;
    let crc = -1;
    for (const b of chunk.subarray(4, 17)) {
      crc ^= b;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    dv.setUint32(17, ~crc);
    // Replace an existing pHYs even when color-profile chunks precede it.
    let pos = 33,
      skip = 0;
    while (pos + 8 <= blob.size) {
      const header = new DataView(await blob.slice(pos, pos + 8).arrayBuffer());
      const kind = header.getUint32(4);
      if (kind === 0x49444154) break;
      if (kind === 0x70485973) {
        skip = header.getUint32(0) + 12;
        break;
      }
      pos += header.getUint32(0) + 12;
    }
    return new Blob([blob.slice(0, pos), chunk, blob.slice(pos + skip)], { type });
  }
  // WebP: preserve color and alpha flags. Add an EXIF TIFF directory
  // containing only XResolution, YResolution and ResolutionUnit.
  const extended = tag(12) === 'VP8X';
  const prefix = new Uint8Array(30),
    p = new DataView(prefix.buffer);
  prefix.set(head.slice(0, extended ? 30 : 12));
  if (!extended) {
    prefix.set([86, 80, 56, 88, 10, 0, 0, 0], 12);
    if (tag(12) === 'VP8L' && head[24] & 16) prefix[20] |= 16;
    p.setUint32(24, w - 1, true);
    prefix[27] = (h - 1) & 255;
    prefix[28] = (h - 1) >> 8;
  }
  prefix[20] |= 8;
  const exif = new Uint8Array(74),
    d = new DataView(exif.buffer);
  exif.set([69, 88, 73, 70, 66, 0, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0, 3, 0]);
  for (const [i, key] of [282, 283, 296].entries()) {
    const at = 18 + 12 * i;
    d.setUint16(at, key, true);
    d.setUint16(at + 2, i === 2 ? 3 : 5, true);
    d.setUint32(at + 4, 1, true);
    d.setUint32(at + 8, i === 2 ? 2 : 50 + 8 * i, true);
  }
  for (const at of [58, 66]) {
    d.setUint32(at, dpi, true);
    d.setUint32(at + 4, 1, true);
  }
  const body = blob.slice(extended ? 30 : 12);
  p.setUint32(4, 22 + body.size + exif.length, true);
  return new Blob([prefix, body, exif], { type });
}

// The output canvas always has the requested pixel dimensions. Only quality
// changes during size fitting, so the image remains valid for fixed-size forms.
async function encode(canvas, type, cap, signal, report, dpi) {
  let best, smallest;
  async function sample(q) {
    signal.throwIfAborted();
    report('Encoding at ' + q + '% quality…', Math.min(0.95, ++attempt / 10));
    let blob = await toBlob(canvas, type, q / 100);
    signal.throwIfAborted();
    requireThat(blob.type === type, 'This browser cannot export that format. Choose JPG or PNG.');
    blob = await density(blob, dpi, canvas.width, canvas.height);
    const item = { blob, q };
    if (!smallest || blob.size < smallest.blob.size) smallest = item;
    if (!cap || blob.size <= cap) {
      if (!best || q > best.q) best = item;
      return true;
    }
    return false;
  }
  let attempt = 0;
  if (type === 'image/png' || !cap) {
    await sample(95);
    return smallest;
  }
  if (await sample(100)) return best;
  if (!(await sample(1))) return smallest;
  let lo = 1,
    hi = 100;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await sample(mid)) lo = mid;
    else hi = mid;
    await tick();
  }
  return best;
}
function paint(c, img, o) {
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.save();
  ctx.scale(c.width / o.w, c.height / o.h);
  if (o.type === 'image/jpeg' || o.white) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, o.w, o.h);
  }
  let w = o.w,
    h = o.h;
  if (o.fit !== 'stretch') {
    const scale = (o.fit === 'crop' ? Math.max : Math.min)(
      o.w / img.naturalWidth,
      o.h / img.naturalHeight,
    );
    w = img.naturalWidth * scale;
    h = img.naturalHeight * scale;
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (o.w - w) * o.x, (o.h - h) * o.y, w, h);
  ctx.restore();
}
export async function mount({ root, file, signal, add, go, reload }) {
  root.innerHTML = `<div class="workspace ir" id="operations">
 <section class="panel file-panel"><div id="files"></div>
 <div class="ir-info" id="ir-original" role="status">Reading image…</div>
 <div class="ir-stage"><canvas aria-label="Output framing preview"></canvas></div>
 <p class="ir-info" id="ir-caption"></p></section>
 <section class="panel options">
 <h3>Image dimensions</h3>
 <label class="field">Size preset<select id="ir-preset">
 <option value="">Custom dimensions</option>
 <option value="passport">Passport photo · 35 × 45 mm</option>
 <option value="stamp">Stamp photo · 20 × 25 mm</option>
 <option value="signature">Signature · 140 × 60 px</option>
 <option value="photo">Print · 4 × 6 in</option></select></label>
 <small>Editable examples at 300 DPI. Check your application’s requirements.</small>
 <div class="ir-pair">
 <label class="field">Measure in<select id="ir-measure"><option value="px">Pixels (px)</option><option value="cm">cm</option><option value="mm">mm</option><option value="in">Inches</option><option value="%">Percent (%)</option></select></label>
 <label class="field">Print DPI<select id="ir-dpi"><option>72</option><option>96</option><option>150</option><option>200</option><option selected>300</option><option>600</option><option value="custom">Custom</option></select></label></div>
 <label class="field" id="ir-custom-row" hidden>Custom DPI (1–2400)<input id="ir-custom" type="number" value="300" min="1" max="2400" step="1"></label>
 <div class="ir-pair">
 <label class="field"><span id="ir-wl">Width (px)</span><input id="ir-w" type="number" min="1" required></label>
 <label class="field"><span id="ir-hl">Height (px)</span><input id="ir-h" type="number" min="1" required></label>
 </div>
 <div class="ir-info" id="ir-converted" aria-live="polite"></div>
 <label class="field check"><input type="checkbox" id="ir-lock">Lock original aspect ratio</label>
 <label class="field">Fit image<select id="ir-fit">
 <option value="pad">Fit entire image · add margins</option>
 <option value="crop">Crop to fill</option>
 <option value="stretch">Stretch to fit</option></select></label>
 <div id="ir-offset" hidden>
 <label class="field">Horizontal position<input type="range" id="ir-x" value="50"></label>
 <label class="field">Vertical position<input type="range" id="ir-y" value="50"></label></div>
 <label class="field">Output format<select id="ir-type"><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option><option value="image/png">PNG · lossless</option></select></label>
 <label class="field check" hidden><input type="checkbox" id="ir-white">White background</label>
 <div class="ir-pair">
 <label class="field">Maximum size<input id="ir-size" type="number" inputmode="decimal" step="any" min="0.001" placeholder="Optional" value="100"></label>
 <label class="field">Unit<select id="ir-unit"><option>KB</option><option>MB</option></select></label></div>
 <div class="row ir-presets">${[20, 50, 100, 200, 500].map((n) => '<button data-kb="' + n + '">' + n + ' KB</button>').join('')}<button data-kb="">No limit</button></div>
 <p class="note" id="ir-hint"></p>
 <p role="alert" id="ir-error"></p>
 <button id="run" class="primary full" disabled>Resize &amp; compress</button>
 <button class="subtle full" id="ir-reset">Reset to original dimensions</button>
 </section></div><div id="result"></div>`;
  const q = (s) => root.querySelector(s),
    get = (id) => q('#ir-' + id);
  listFiles(q('#files'), byId('resize-image'), reload, add);
  const img = new Image(),
    url = URL.createObjectURL(file),
    preview = q('canvas');
  let outputURL;
  function discard() {
    if (outputURL) URL.revokeObjectURL(outputURL);
    outputURL = null;
    q('#result').replaceChildren();
    state.output = null;
  }
  signal.addEventListener(
    'abort',
    () => {
      URL.revokeObjectURL(url);
      if (outputURL) URL.revokeObjectURL(outputURL);
      img.removeAttribute('src');
      release(preview);
    },
    { once: true },
  );
  img.src = url;
  try {
    await img.decode();
    requireThat(
      img.naturalWidth * img.naturalHeight <= (mobile ? 36000000 : 80000000),
      'Image is too large to process on this device.',
    );
  } catch (e) {
    if (!signal.aborted)
      get('original').textContent =
        e.name === 'EncodingError'
          ? 'Unable to read this file. Choose a valid JPG, PNG or WebP.'
          : e.message;
    return;
  }
  if (signal.aborted) return;
  const iw = img.naturalWidth,
    ih = img.naturalHeight;
  get('original').textContent = 'Original · ' + iw + ' × ' + ih + ' px · ' + size(file.size);
  const width = get('w'),
    height = get('h'),
    amount = get('size'),
    unit = get('unit'),
    run = q('#run');
  const measure = get('measure'),
    resolution = get('dpi'),
    custom = get('custom'),
    preset = get('preset');
  const presets = {
    passport: ['mm', 35, 45, 'crop'],
    stamp: ['mm', 20, 25, 'crop'],
    signature: ['px', 140, 60, 'pad'],
    photo: ['in', 4, 6, 'crop'],
  };
  // Keep unrounded physical values across conversions. Percentage always
  // refers to the original dimensions, independently for each axis.
  let mode = 'px',
    dpi = 300,
    exact = [iw, ih];
  const physical = () => ['mm', 'cm', 'in'].includes(mode);
  const factor = (i) =>
    mode === '%' ? [iw, ih][i] / 100 : physical() ? dpi / { mm: 25.4, cm: 2.54, in: 1 }[mode] : 1;
  const selectedDpi = () =>
    resolution.value === 'custom' ? custom.valueAsNumber : Number(resolution.value);
  function display() {
    for (const [i, input] of [width, height].entries()) {
      input.min = mode === 'px' ? '1' : '0';
      input.step = mode === 'px' ? '1' : 'any';
      input.inputMode = mode === 'px' ? 'numeric' : 'decimal';
      input.value = Number.isFinite(exact[i])
        ? Number((exact[i] / factor(i)).toFixed(mode === 'px' ? 0 : 7))
        : '';
      get(i ? 'hl' : 'wl').textContent = (i ? 'Height' : 'Width') + ' (' + mode + ')';
    }
    get('custom-row').hidden = resolution.value !== 'custom';
  }
  function dimensions(target) {
    if (target === preset) {
      if (!preset.value) return;
      const [u, a, b, fit] = presets[preset.value];
      mode = measure.value = u;
      dpi = 300;
      resolution.value = '300';
      get('lock').checked = false;
      get('fit').value = fit;
      get('x').value = get('y').value = 50;
      exact = [a * factor(0), b * factor(1)];
      display();
    } else if (target === measure) {
      mode = measure.value;
      display();
    } else if (target === resolution || target === custom) {
      get('custom-row').hidden = resolution.value !== 'custom';
      const next = selectedDpi();
      if (!Number.isInteger(next) || next < 1 || next > 2400) return;
      if (physical()) exact = exact.map((v) => (v * next) / dpi);
      dpi = next;
      if (!physical()) preset.value = '';
      display();
    } else if (target === width || target === height || target === get('lock')) {
      if (target === get('lock') && !target.checked) return;
      preset.value = '';
      const i = target === height ? 1 : 0;
      const input = i ? height : width,
        other = i ? width : height;
      exact[i] = input.valueAsNumber * factor(i);
      if (get('lock').checked && exact[i] > 0) {
        exact[1 - i] = exact[i] * (i ? iw / ih : ih / iw);
        other.value = Number((exact[1 - i] / factor(1 - i)).toFixed(mode === 'px' ? 0 : 7));
      }
    }
  }
  function current() {
    requireThat(
      Number.isInteger(selectedDpi()) && selectedDpi() >= 1 && selectedDpi() <= 2400,
      'Enter a whole DPI from 1 to 2400.',
    );
    requireThat(
      mode !== 'px' || [width, height].every((el) => Number.isInteger(el.valueAsNumber)),
      'Use whole numbers for pixel dimensions.',
    );
    const [w, h] = exact.map((v) => Math.round(v + 1e-9)),
      type = get('type').value;
    get('converted').textContent = [w, h].every((v) => Number.isFinite(v) && v > 0)
      ? w +
        ' × ' +
        h +
        ' px · ' +
        dpi +
        ' DPI · ' +
        ((w * 2.54) / dpi).toFixed(2) +
        ' × ' +
        ((h * 2.54) / dpi).toFixed(2) +
        ' cm' +
        (mode === '%' ? ' · % of original' : '')
      : '';
    const cap =
      amount.value === ''
        ? 0
        : Math.floor(amount.valueAsNumber * (unit.value === 'MB' ? 1e6 : 1000) + 1e-6);
    requireThat(
      [w, h].every((v) => Number.isInteger(v) && v > 0),
      'Enter positive dimensions that produce at least one pixel per side.',
    );
    requireThat(
      w <= LIMIT.side && h <= LIMIT.side && w * h <= LIMIT.pixels,
      'Choose a smaller output. Device limit is ' +
        LIMIT.side +
        ' px per side and ' +
        LIMIT.pixels / 1e6 +
        ' megapixels.',
    );
    requireThat(
      !amount.validity.badInput &&
        (!amount.value || (Number.isSafeInteger(cap) && cap >= 1 && cap <= 1e9)),
      'Enter a valid positive size or leave it blank.',
    );
    return {
      w,
      h,
      type,
      cap,
      dpi,
      fit: get('fit').value,
      x: get('x').valueAsNumber / 100,
      y: get('y').valueAsNumber / 100,
      white: get('white').checked,
    };
  }
  function update() {
    discard();
    run.disabled = true;
    get('converted').textContent = '';
    get('white').parentElement.hidden = get('type').value === 'image/jpeg';
    get('offset').hidden = get('fit').value !== 'crop';
    get('hint').textContent =
      (get('type').value === 'image/png'
        ? 'PNG size is checked only. Choose JPG or WebP for automatic quality adjustment.'
        : 'The highest tested quality within your limit is used. Pixel dimensions stay fixed.') +
      ' 1 KB = 1,000 bytes. Animated images export as a still.';
    try {
      const o = current();
      const s = Math.min(1, 900 / o.w, 760 / o.h);
      preview.width = Math.max(1, Math.round(o.w * s));
      preview.height = Math.max(1, Math.round(o.h * s));
      paint(preview, img, o);
      preview.hidden = false;
      get('caption').textContent =
        'Preview · ' +
        o.w +
        ' × ' +
        o.h +
        ' px' +
        (o.w > iw || o.h > ih ? ' · Enlarging may soften detail.' : '');
      get('error').textContent = '';
      run.disabled = false;
    } catch (e) {
      preview.hidden = true;
      get('caption').textContent = '';
      get('error').textContent = e.message;
    }
  }
  function reset(original) {
    const s = original
      ? 1
      : Math.min(1, LIMIT.side / Math.max(iw, ih), Math.sqrt(LIMIT.pixels / (iw * ih)));
    width.value = Math.max(1, Math.floor(iw * s));
    height.value = Math.max(1, Math.floor(ih * s));
    mode = measure.value = 'px';
    preset.value = '';
    exact = [width.valueAsNumber, height.valueAsNumber];
    display();
    get('x').value = get('y').value = 50;
    update();
    if (s < 1) get('caption').textContent += ' · Initial dimensions reduced to fit device limits.';
  }
  get('reset').onclick = () => reset(true);
  q('#operations').oninput = (e) => {
    if (e.target === unit && amount.value)
      amount.value = +(amount.valueAsNumber * (unit.value === 'MB' ? 0.001 : 1000)).toFixed(6);
    dimensions(e.target);
    update();
  };
  for (const b of root.querySelectorAll('[data-kb]'))
    b.onclick = () => {
      unit.value = 'KB';
      amount.value = b.dataset.kb;
      update();
    };
  run.onclick = () =>
    execute(
      async (report, stop) => {
        const o = current(),
          c = document.createElement('canvas');
        c.width = o.w;
        c.height = o.h;
        try {
          paint(c, img, o);
          const { blob, q: quality } = await encode(c, o.type, o.cap, stop, report, o.dpi);
          const ext = o.type === 'image/jpeg' ? 'jpg' : o.type.split('/')[1];
          const over = o.cap && blob.size > o.cap;
          return {
            name: base(file) + '-' + o.w + 'x' + o.h + '.' + ext,
            blob,
            displaySize: size(blob.size),
            message:
              (over
                ? 'Above limit. Reduce dimensions or change format. '
                : o.cap
                  ? 'Within size limit. '
                  : '') +
              o.w +
              ' × ' +
              o.h +
              ' px · ' +
              o.dpi +
              ' DPI' +
              (ext === 'png' ? ' · Lossless PNG' : ' · Quality ' + quality + '%'),
            review(host) {
              if (over) host.querySelector('.done strong').textContent = 'Target not reached';
              const final = new Image();
              final.className = 'photo';
              final.alt = 'Encoded output preview';
              if (outputURL) URL.revokeObjectURL(outputURL);
              outputURL = URL.createObjectURL(blob);
              final.src = outputURL;
              host.querySelector('.done').append(final);
            },
          };
        } finally {
          release(c);
        }
      },
      go,
      signal,
    );
  reset(false);
}
