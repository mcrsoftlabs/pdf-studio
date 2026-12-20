import { sealPanel } from '../seals.js';
import { parseRanges, requireThat } from '../core.js';
const panels = new WeakMap();
import { applyInk } from '../ink.js';
import { field, choose, number, today } from '../fields.js';
export const fields = [
  choose('mode', 'Place on page', {
    draw: 'Draw signature',
    seal: 'Signature & seal library',
    typed: 'Type a signature',
    date: 'Date stamp',
  }),
  field('name', 'Signature text', 'text', '', { placeholder: 'Your name' }),
  field('date', 'Stamp date', 'date', today()),
  number('weight', 'Pen width (pt)', 2, 1, 16),
  number('size', 'Text size (pt)', 18, 6, 120),
  number('sealWidth', 'Signature / seal width (% of page)', 24, 3, 95),
  field('autoDate', 'Add today’s date below seal', 'checkbox', false),
  field('repeat', 'Repeat all placed marks on selected pages', 'checkbox', false),
  field('range', 'Repeat on pages', 'text', '', { placeholder: 'All pages or 1, 3-5' }),
  field('color', 'Ink color', 'color', '#143e90'),
];
export const note =
  'Draw directly or choose Signature & seal library for reusable images. This creates a visual signature without a digital certificate.';
export function setup({ form, extra, signal }) {
  panels.set(form, sealPanel(extra, signal));
  const refresh = () => {
    const visible = form.querySelector('[data-key=mode]').value === 'seal';
    extra.hidden = !visible;
    for (const key of ['sealWidth', 'autoDate', 'range']) {
      const c = form.querySelector('[data-key=' + key + ']');
      c.disabled = c.parentElement.hidden =
        key === 'range' ? !form.querySelector('[data-key=repeat]').checked : !visible;
    }
  };
  form.addEventListener('change', refresh);
  refresh();
}
export const brush = (o, form) => ({
  image: o.mode === 'seal' ? panels.get(form)?.() : null,
  fraction: o.sealWidth / 100,
  stampDate: o.autoDate ? today() : '',
  mode: o.mode,
  color: o.color,
  text: o.mode === 'date' ? o.date : o.name,
  size: o.mode === 'draw' ? o.weight : o.size,
});
export async function run(job) {
  if (job.options.repeat) {
    requireThat(
      new Set(job.marks.map((m) => m.index)).size === 1,
      'Place all repeated marks on a single source page.'
    );
    const { withView } = await import('../core.js');
    const ids = await withView(job.file, (p) => [
      ...new Set(parseRanges(job.options.range, p.numPages)),
    ]);
    job = { ...job, marks: ids.flatMap((index) => job.marks.map((m) => ({ ...m, index }))) };
  }
  return applyInk(job, 'signed');
}
