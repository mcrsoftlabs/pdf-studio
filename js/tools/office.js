import {
  applyLayers,
  imageCanvas,
  release,
  requireThat,
  parseRanges,
  openPdf,
  savePdf,
  withView,
  origin,
  bytes,
  toBlob,
} from '../core.js';
import { field, choose, number, pages, today } from '../fields.js';
export const note =
  'Add a file reference, Bates numbers, date, office stamp or a letterhead image to selected pages. Text marks are visual.';
export const fields = [
  choose('kind', 'Office mark', {
    reference: 'File number',
    bates: 'Bates numbering',
    stamp: 'Office stamp',
    date: 'Date stamp',
    letter: 'Letterhead image',
  }),
  field('reference', 'File number or prefix', 'text', '', { placeholder: 'KFD/… or REF-' }),
  choose('stamp', 'Stamp', {
    DRAFT: 'DRAFT',
    APPROVED: 'APPROVED',
    RECEIVED: 'RECEIVED',
    CONFIDENTIAL: 'CONFIDENTIAL',
    COPY: 'COPY',
    custom: 'Custom text',
  }),
  field('custom', 'Custom stamp'),
  field('date', 'Date', 'date', today()),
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
  number('width', 'Letterhead width (%)', 90, 10, 100),
  pages,
];
const images = new WeakMap();
export function setup({ form, extra, file }) {
  extra.innerHTML =
    '<label class="field">Choose letterhead (PNG or JPG)<input type="file" accept="image/png,image/jpeg,image/webp"></label>';
  const input = extra.querySelector('input');
  input.onchange = () => images.set(file, input.files[0]);
  images.delete(file);
  const update = () => {
    const kind = form.querySelector('[data-key=kind]').value;
    for (const el of form.querySelectorAll('[data-key]')) {
      const k = el.dataset.key;
      const show = {
        reference: ['reference', 'bates'],
        date: ['date'],
        stamp: ['stamp'],
        custom: ['stamp'],
        first: ['bates'],
        digits: ['bates'],
        width: ['letter'],
      }[k];
      el.parentElement.hidden =
        (show && !show.includes(kind)) ||
        (k === 'custom' && form.querySelector('[data-key=stamp]').value !== 'custom') ||
        (kind === 'letter' && ['color', 'size'].includes(k));
      el.disabled = el.parentElement.hidden;
    }
    extra.hidden = kind !== 'letter';
  };
  form.onchange = update;
  update();
}
export async function run(job) {
  const o = job.options;
  if (o.kind === 'letter') {
    const f = images.get(job.file);
    requireThat(f, 'Choose a letterhead image.');
    const c = await imageCanvas(f);
    try {
      const doc = await openPdf(job.file),
        img = await doc.embedPng(await bytes(await toBlob(c)));
      await withView(job.file, async (viewer) => {
        const ids = [...new Set(parseRanges(o.pages, viewer.numPages))];
        for (const [i, id] of ids.entries()) {
          job.report('Adding letterhead…', i / ids.length);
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
          const x =
            o.place[1] === 'l' ? m : o.place[1] === 'r' ? v.width - m - w : (v.width - w) / 2;
          const y =
            o.place[0] === 't' ? v.height - m - h : o.place[0] === 'b' ? m : (v.height - h) / 2;
          const [a, b] = v.convertToPdfPoint(x, v.height - y);
          doc.getPage(id).drawImage(img, { ...origin(v), x: a, y: b, width: w, height: h });
          page.cleanup();
        }
      });
      return savePdf(job.file, 'letterhead', doc);
    } finally {
      release(c);
    }
  }
  return applyLayers(job, 'office', (c, v, index, i) => {
    const t = (
      o.kind === 'bates'
        ? o.reference + String(+o.first + i).padStart(o.digits, '0')
        : o.kind === 'stamp'
          ? o.stamp === 'custom'
            ? o.custom
            : o.stamp
          : o.kind === 'date'
            ? o.date
            : o.reference
    ).trim();
    requireThat(t, 'Enter the office text.');
    const ctx = c.getContext('2d'),
      m = o.margin,
      pad = o.kind === 'stamp' ? o.size * 0.5 : 0;
    ctx.scale(c.width / v.width, c.height / v.height);
    ctx.font = 'bold ' + o.size + 'px Inter, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ctx.strokeStyle = o.color;
    const w = Math.min(v.width - 2 * m, ctx.measureText(t).width + 2 * pad),
      h = o.size * 1.55 + pad;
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
