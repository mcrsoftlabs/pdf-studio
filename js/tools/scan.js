import { pictures, pictureSettings } from '../pictures.js';
import { choose, number, field, values } from '../fields.js';
import { imageCanvas, release, clamp, errorText } from '../core.js';
import { detect, full, valid, processScan } from '../scanner.js';
const corners = new WeakMap();
export const fields = [
  field('correct', 'Correct perspective & crop', 'checkbox', true),
  field('shadow', 'Reduce shadows', 'checkbox', true),
  choose(
    'filter',
    'Scan filter',
    { document: 'Black and white', gray: 'Grayscale', color: 'Original color' },
    'gray'
  ),
  number('threshold', 'Black and white threshold', 156, 10, 245),
  ...pictureSettings,
];
export const note =
  'Photograph the whole sheet against a contrasting surface. Review the detected corners before saving.';
export const run = (job) =>
  pictures(job, (c, o, file) =>
    processScan(c, o.correct ? (corners.get(file)?.q ?? detect(c)) : null, o)
  );
export async function setup({ form, files, signal }) {
  const host = document.createElement('div');
  host.className = 'scan-board';
  document.querySelector('.photo').replaceWith(host);
  host.innerHTML =
    '<div class="scan-nav"><button id="scan-prev" aria-label="Previous photo">‹</button><strong></strong><button id="scan-next" aria-label="Next photo">›</button></div><div class="scan-frame"><canvas aria-label="Document preview"></canvas></div><div class="scan-actions"><button id="scan-auto">Detect edges</button><button id="scan-reset">Full photo</button><button id="scan-view">Preview scan</button></div><p role="status" class="note"></p>';
  const get = (s) => host.querySelector(s),
    canvas = get('canvas'),
    ctx = canvas.getContext('2d'),
    hint = get('p'),
    toggle = get('#scan-view');
  const checked = form.querySelector('[data-key=correct]'),
    threshold = form.querySelector('[data-key=threshold]');
  let source,
    index = 0,
    preview = false,
    drag,
    serial = 0;
  const current = () => corners.get(files[index]);
  const redraw = () => {
    threshold.parentElement.hidden = values(form).filter !== 'document';
    threshold.disabled = threshold.parentElement.hidden;
    if (!source) return;
    const o = values(form),
      { q, message } = current();
    canvas.width = source.width;
    canvas.height = source.height;
    ctx.drawImage(source, 0, 0);
    toggle.textContent = preview ? 'Edit corners' : 'Preview scan';
    canvas.style.touchAction = preview || !o.correct ? 'pan-y' : 'none';
    if (preview) {
      processScan(canvas, q, o);
      hint.textContent =
        'Processed preview · Settings apply to all pages. Corners are saved per photo.';
      return;
    }
    if (!o.correct) {
      hint.textContent = 'Full image. Enable perspective correction to adjust corners.';
      return;
    }
    hint.textContent = message + ' Drag the four handles to adjust.';
    const width = canvas.width,
      height = canvas.height;
    const unit = width / Math.max(1, canvas.getBoundingClientRect().width);
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.moveTo(q[0][0] * width, q[0][1] * height);
    for (const [x, y] of q) ctx.lineTo(x * width, y * height);
    ctx.closePath();
    ctx.fillStyle = '#100e2b80';
    ctx.fill('evenodd');
    ctx.strokeStyle = '#13ead8';
    ctx.lineWidth = 2.5 * unit;
    ctx.stroke();
    for (const [x, y] of q) {
      ctx.beginPath();
      ctx.arc(x * width, y * height, 9 * unit, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.fill();
      ctx.strokeStyle = '#5539bf';
      ctx.stroke();
    }
  };
  const auto = () => {
    const q = detect(source);
    corners.set(files[index], {
      q: q || full(),
      message: q ? 'Edges detected.' : 'Edges unclear. Full photo selected.',
    });
  };
  async function open(i) {
    const token = ++serial;
    index = i;
    drag = null;
    release(source);
    source = null;
    get('strong').textContent = 'Page ' + (i + 1) + ' / ' + files.length;
    get('#scan-prev').disabled = i === 0;
    get('#scan-next').disabled = i === files.length - 1;
    hint.textContent = 'Reading photo…';
    canvas.hidden = true;
    try {
      const c = await imageCanvas(files[i], 840);
      if (signal.aborted || token !== serial) {
        release(c);
        return;
      }
      source = c;
      canvas.hidden = false;
      if (!current()) auto();
      redraw();
    } catch (e) {
      if (token === serial) hint.textContent = errorText(e);
    }
  }
  get('#scan-prev').onclick = () => open(index - 1);
  get('#scan-next').onclick = () => open(index + 1);
  get('#scan-auto').onclick = () => {
    if (!source) return;
    preview = false;
    checked.checked = true;
    auto();
    redraw();
  };
  get('#scan-reset').onclick = () => {
    if (!source) return;
    preview = false;
    checked.checked = true;
    corners.set(files[index], { q: full(), message: 'Full photo selected.' });
    redraw();
  };
  toggle.onclick = () => {
    preview = !preview;
    redraw();
  };
  form.addEventListener('input', redraw);
  canvas.onpointerdown = (e) => {
    if (!source || !e.isPrimary || preview || !checked.checked || drag) return;
    const r = canvas.getBoundingClientRect();
    const d = current().q.map(([x, y]) =>
      Math.hypot(e.clientX - r.left - x * r.width, e.clientY - r.top - y * r.height)
    );
    if (Math.min(...d) > 38) return;
    drag = { id: e.pointerId, k: d.indexOf(Math.min(...d)), old: current() };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const r = canvas.getBoundingClientRect(),
      q = current().q.slice();
    q[drag.k] = [
      clamp((e.clientX - r.left) / r.width, 0, 1),
      clamp((e.clientY - r.top) / r.height, 0, 1),
    ];
    if (valid(q)) {
      corners.set(files[index], { q, message: 'Corners adjusted.' });
      redraw();
    }
  };
  canvas.onpointerup = canvas.onlostpointercapture = (e) => {
    if (drag?.id === e.pointerId) drag = null;
  };
  canvas.onpointercancel = (e) => {
    if (drag?.id === e.pointerId) {
      corners.set(files[index], drag.old);
      drag = null;
      redraw();
    }
  };
  signal.addEventListener('abort', () => release(source), { once: true });
  await open(0);
}
