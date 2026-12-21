import { base, LIMIT, mobile, release, toBlob, requireThat, tick } from '../core.js';
import { listFiles, execute, state } from '../ui.js';
import { byId } from '../catalog.js';

export const note =
  'Choose one JPG, PNG or WebP. Set the exact pixel dimensions and an optional size limit. Processing stays on this device.';
const size = (n) => n.toLocaleString('en-US') + ' bytes · ' + (n / 1000).toFixed(2) + ' KB';

// The output canvas always has the requested pixel dimensions. Only quality
// changes during size fitting, so the image remains valid for fixed-size forms.
async function encode(canvas, type, cap, signal, report) {
  let best, smallest;
  async function sample(q) {
    signal.throwIfAborted();
    report('Encoding at ' + q + '% quality…', Math.min(0.95, ++attempt / 10));
    const blob = await toBlob(canvas, type, q / 100);
    signal.throwIfAborted();
    requireThat(blob.type === type, 'This browser cannot export that format. Choose JPG or PNG.');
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
 <div class="ir-pair">
 <label class="field">Width (px)<input id="ir-w" type="number" min="1" required></label>
 <label class="field">Height (px)<input id="ir-h" type="number" min="1" required></label>
 </div>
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
  function current() {
    const w = width.valueAsNumber,
      h = height.valueAsNumber,
      type = get('type').value;
    const cap =
      amount.value === ''
        ? 0
        : Math.floor(amount.valueAsNumber * (unit.value === 'MB' ? 1e6 : 1000) + 1e-6);
    requireThat(
      [w, h].every((v) => Number.isInteger(v) && v > 0),
      'Enter whole pixel dimensions greater than zero.',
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
      fit: get('fit').value,
      x: get('x').valueAsNumber / 100,
      y: get('y').valueAsNumber / 100,
      white: get('white').checked,
    };
  }
  function update() {
    discard();
    run.disabled = true;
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
    get('x').value = get('y').value = 50;
    update();
    if (s < 1) get('caption').textContent += ' · Initial dimensions reduced to fit device limits.';
  }
  get('reset').onclick = () => reset(true);
  q('#operations').oninput = (e) => {
    if (e.target === unit && amount.value)
      amount.value = +(amount.valueAsNumber * (unit.value === 'MB' ? 0.001 : 1000)).toFixed(6);
    if (get('lock').checked) {
      if ((e.target === width || e.target === get('lock')) && width.valueAsNumber > 0)
        height.value = Math.max(1, Math.round((width.valueAsNumber * ih) / iw));
      if (e.target === height && height.valueAsNumber > 0)
        width.value = Math.max(1, Math.round((height.valueAsNumber * iw) / ih));
    }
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
          const { blob, q: quality } = await encode(c, o.type, o.cap, stop, report);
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
              ' px' +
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
