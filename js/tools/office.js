import {
  applyLayers,
  release,
  requireThat,
  parseRanges,
  openPdf,
  savePdf,
  withView,
  origin,
  bytes,
  toBlob,
  url,
} from '../core.js';
import { field, choose, number, pages, today } from '../fields.js';
import { dispatch } from '../office/dispatch.js';
import { letterheads } from '../office/library.js';
import { headings, indexPDF } from '../office/index.js';
import { codePreview, codeCanvas } from '../office/codes.js';
import { sealPanel } from '../seals.js';
export const note =
  'Choose a PDF for office marks or a linked index. Use the register separately to record dispatches on this device.';
export const fields = [
  choose('kind', 'Office tool', {
    reference: 'File number',
    date: 'Date stamp',
    letter: 'Letterhead manager',
    stamp: 'Office stamp',
    seal: 'Stamp & seal library',
    qr: 'QR code',
    barcode: 'Barcode • Code 128',
    index: 'PDF index',
    annex: 'Annexure numbering',
    bates: 'Bates numbering',
  }),
  field('reference', 'File number or Bates prefix', 'text', '', { placeholder: 'KFD/… or REF-' }),
  field('withDate', 'Include date', 'checkbox', false),
  choose('dateMode', 'Date source', { today: 'Today • at export', manual: 'Choose date' }),
  field('date', 'Date', 'date', today()),
  choose('format', 'Date format', {
    day: 'DD/MM/YYYY',
    iso: 'YYYY-MM-DD',
    english: 'English month',
    ml: 'Malayalam • മലയാളം',
  }),
  choose('stamp', 'Stamp', {
    DRAFT: 'DRAFT',
    APPROVED: 'APPROVED',
    RECEIVED: 'RECEIVED',
    CONFIDENTIAL: 'CONFIDENTIAL',
    COPY: 'COPY',
    custom: 'Custom text',
  }),
  field('custom', 'Custom stamp'),
  field('payload', 'Code contents', 'textarea', '', { placeholder: 'File number, link or text' }),
  field('heading', 'Index heading', 'text', 'Index'),
  field('entries', 'Index rows', 'textarea', '', {
    placeholder: '1 | Cover letter\n3 | Estimate',
    hint: 'Original page number | Title. One entry per line. Output numbering includes inserted index sheets.',
  }),
  field('prefix', 'Annexure label', 'text', 'Annexure'),
  choose('style', 'Numbering', { roman: 'I, II, III', decimal: '1, 2, 3', alpha: 'A, B, C' }),
  number('first', 'Start number', 1, 0, 99999999),
  number('digits', 'Minimum digits', 6, 1, 10),
  choose('place', 'Placement', {
    tl: 'Top left',
    tc: 'Top centre',
    tr: 'Top right',
    cc: 'Centre',
    bl: 'Bottom left',
    bc: 'Bottom centre',
    br: 'Bottom right',
  }),
  number('margin', 'Inset (pt)', 28, 0, 100),
  number('size', 'Text size (pt)', 14, 6, 80),
  field('color', 'Ink', 'color', '#223c78'),
  number('width', 'Image width (% of page)', 90, 5, 100),
  pages,
];
const sessions = new WeakMap();
export function empty({ main, signal }) {
  const host = document.createElement('div');
  host.className = 'of-quick';
  main.querySelector('#dropzone').before(host);
  dispatch(host, signal);
}
function dateText(o) {
  const iso = o.dateMode === 'manual' ? o.date : today();
  requireThat(iso, 'Choose a date.');
  const [y, m, d] = iso.split('-');
  if (o.format === 'ml')
    return (
      d +
      ' ' +
      'ജനുവരി ഫെബ്രുവരി മാർച്ച് ഏപ്രിൽ മേയ് ജൂൺ ജൂലൈ ഓഗസ്റ്റ് സെപ്റ്റംബർ ഒക്ടോബർ നവംബർ ഡിസംബർ'.split(
        ' '
      )[+m - 1] +
      ' ' +
      y
    );
  if (o.format === 'english')
    return (
      d + ' ' + new Date(iso + 'T12:00:00').toLocaleString('en-GB', { month: 'long' }) + ' ' + y
    );
  return o.format === 'iso' ? iso : [d, m, y].join('/');
}
function sequence(n, style) {
  requireThat(n > 0 && Number.isInteger(n), 'Start annexure numbering at 1 or higher.');
  if (style === 'decimal') return String(n);
  let text = '';
  if (style === 'alpha') {
    while (n) {
      n--;
      text = String.fromCharCode(65 + (n % 26)) + text;
      n = Math.floor(n / 26);
    }
    return text;
  }
  requireThat(n <= 3999, 'Roman numerals support up to 3999. Choose decimal or letters.');
  for (const [v, s] of [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ])
    while (n >= v) {
      text += s;
      n -= v;
    }
  return text;
}
export function setup({ form, extra, file, signal, stage }) {
  const f = (k) => form.querySelector('[data-key="' + k + '"]');
  const run = document.querySelector('#run');
  extra.className = 'of-extra';
  extra.innerHTML = `<section data-part="letter"></section><section data-part="seal"></section><section data-part="code"></section>
 <section data-part="index"><button data-generate>Generate from pages</button><p class="note">Uses the first text line from each selected page. Review and edit before saving. Scans may need manual titles.</p><small role="status"></small></section>
 <p class="note" data-tip></p>`;
  const part = (k) => extra.querySelector('[data-part="' + k + '"]');
  const session = { letter: letterheads(part('letter'), signal) };
  sessions.set(file, session);
  signal.addEventListener('abort', () => sessions.delete(file), { once: true });
  const preview = codePreview(part('code'), f('kind'), f('payload'), signal);
  f('payload').oninput = preview;
  const menu = document.createElement('div');
  menu.className = 'of-quick';
  form.before(menu);
  dispatch(menu, signal, () => f('reference').value);
  const generate = extra.querySelector('[data-generate]');
  generate.onclick = async () => {
    const msg = part('index').querySelector('small');
    if (f('entries').value.trim() && !confirm('Replace current rows with suggested titles?'))
      return;
    generate.disabled = true;
    run.disabled = true;
    try {
      await stage.ready;
      requireThat(stage.pdf, 'Wait for a valid PDF preview.');
      f('entries').value = await headings(
        stage.pdf,
        f('pages').value,
        signal,
        (t) => (msg.textContent = t)
      );
      msg.textContent = 'Rows generated. Check the titles and original page numbers.';
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      generate.disabled = false;
      run.disabled = false;
    }
  };
  const widths = { letter: 90, seal: 20, qr: 22, barcode: 52 };
  let previous;
  function update() {
    const kind = f('kind').value,
      graphic = kind in widths,
      code = ['qr', 'barcode'].includes(kind);
    if (kind !== previous) {
      if (graphic) f('width').value = widths[kind];
      previous = kind;
    }
    const date =
      kind === 'date' || (['reference', 'stamp'].includes(kind) && f('withDate').checked);
    const visible = new Set(['kind', 'pages']);
    if (kind !== 'index') visible.add('place').add('margin');
    if (graphic) visible.add('width');
    else if (kind !== 'index') visible.add('size').add('color');
    if (code) visible.add('payload');
    if (kind === 'index') visible.add('heading').add('entries');
    if (kind === 'annex') visible.add('prefix').add('first').add('style');
    if (kind === 'bates') visible.add('first').add('digits').add('reference');
    if (kind === 'reference') visible.add('reference').add('withDate');
    if (kind === 'stamp') {
      visible.add('stamp').add('withDate');
      if (f('stamp').value === 'custom') visible.add('custom');
    }
    if (date) {
      visible.add('dateMode').add('format');
      if (f('dateMode').value === 'manual') visible.add('date');
    }
    for (const el of form.querySelectorAll('[data-key]'))
      el.disabled = el.parentElement.hidden = !visible.has(el.dataset.key);
    for (const name of ['letter', 'seal', 'index']) part(name).hidden = kind !== name;
    if (kind === 'seal' && !session.seal) {
      session.seal = sealPanel(part('seal'), signal);
      part('seal').querySelector('.note').textContent =
        'Load an image or draw above. Choose placement, width and pages before applying.';
    }
    part('code').hidden = !code;
    preview();
    const tip = extra.querySelector('[data-tip]');
    tip.textContent =
      kind === 'annex'
        ? 'Numbers advance once per selected page in the order entered.'
        : graphic
          ? 'Placed over existing content. Adjust the inset to leave space.'
          : kind === 'index'
            ? 'Pages controls title suggestions only. All original pages are retained.'
            : 'Visual text marks. Choose pages or leave blank for all.';
    if (date)
      try {
        tip.textContent +=
          ' Date · ' +
          dateText({
            dateMode: f('dateMode').value,
            date: f('date').value,
            format: f('format').value,
          });
      } catch {}
    run.textContent = kind === 'index' ? 'Create indexed PDF' : 'Apply to PDF';
  }
  form.addEventListener('change', update);
  update();
}
let meera;
async function fontReady() {
  if (!meera)
    meera = new FontFace('OfficeMeera', 'url("' + url('fonts/Meera-Regular.ttf') + '")')
      .load()
      .then((face) => document.fonts.add(face));
  return meera;
}
async function graphic(job) {
  const o = job.options,
    session = sessions.get(job.file);
  const code = ['qr', 'barcode'].includes(o.kind);
  const c = code ? await codeCanvas(o.kind, o.payload) : session?.[o.kind]?.();
  requireThat(c, 'Choose or unlock an image first.');
  try {
    const doc = await openPdf(job.file),
      img = await doc.embedPng(await bytes(await toBlob(c)));
    await withView(job.file, async (viewer) => {
      const ids = [...new Set(parseRanges(o.pages, viewer.numPages))];
      for (const [i, id] of ids.entries()) {
        job.report('Adding to page ' + (id + 1), i / ids.length);
        const page = await viewer.getPage(id + 1),
          v = page.getViewport({ scale: 1 }),
          m = o.margin;
        const w = Math.min(
            (v.width * o.width) / 100,
            v.width - 2 * m,
            ((v.height - 2 * m) * img.width) / img.height
          ),
          h = (w * img.height) / img.width;
        requireThat(w > 0, 'Reduce the inset.');
        if (code)
          requireThat(w >= Math.min(50, v.width * 0.25), 'Increase code width for readability.');
        const x = o.place[1] === 'l' ? m : o.place[1] === 'r' ? v.width - m - w : (v.width - w) / 2;
        const y =
          o.place[0] === 't' ? v.height - m - h : o.place[0] === 'b' ? m : (v.height - h) / 2;
        const [a, b] = v.convertToPdfPoint(x, v.height - y);
        doc.getPage(id).drawImage(img, { ...origin(v), x: a, y: b, width: w, height: h });
        page.cleanup();
      }
    });
    return savePdf(job.file, o.kind, doc);
  } finally {
    if (code) release(c);
  }
}
export async function run(job) {
  const o = job.options;
  if (['letter', 'seal', 'qr', 'barcode'].includes(o.kind)) return graphic(job);
  if (
    o.format === 'ml' ||
    /[\u0d00-\u0d7f]/.test([o.reference, o.heading, o.entries, o.custom, o.prefix].join(''))
  )
    await fontReady();
  if (o.kind === 'index') return indexPDF(job);
  return applyLayers(job, 'office', (c, v, index, i) => {
    let t = (
      o.kind === 'bates'
        ? o.reference + String(+o.first + i).padStart(o.digits, '0')
        : o.kind === 'annex'
          ? o.prefix + ' ' + sequence(+o.first + i, o.style)
          : o.kind === 'stamp'
            ? o.stamp === 'custom'
              ? o.custom
              : o.stamp
            : o.kind === 'date'
              ? dateText(o)
              : o.reference
    ).trim();
    requireThat(t, 'Enter the office text.');
    if (o.withDate && ['stamp', 'reference'].includes(o.kind)) t += '  ·  ' + dateText(o);
    const ctx = c.getContext('2d'),
      m = o.margin,
      pad = o.kind === 'stamp' ? o.size * 0.5 : 0;
    ctx.scale(c.width / v.width, c.height / v.height);
    ctx.font = 'bold ' + o.size + 'px Inter, OfficeMeera, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ctx.strokeStyle = o.color;
    const w = Math.min(v.width - 2 * m, ctx.measureText(t).width + 2 * pad),
      h = o.size * 1.65 + pad;
    requireThat(w > 2 * pad && h <= v.height - 2 * m, 'Reduce text size or inset.');
    const x = o.place[1] === 'l' ? m : o.place[1] === 'r' ? v.width - m - w : (v.width - w) / 2;
    const y = o.place[0] === 't' ? m : o.place[0] === 'b' ? v.height - h - m : (v.height - h) / 2;
    if (pad) {
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
    }
    ctx.fillText(t, x + pad, y + h / 2, w - 2 * pad);
  });
}
