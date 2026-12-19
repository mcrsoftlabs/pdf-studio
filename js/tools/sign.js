import { applyInk } from '../ink.js';
import { field, choose, number, today } from '../fields.js';
export const fields = [
  choose('mode', 'Place on page', {
    draw: 'Draw signature',
    typed: 'Type a signature',
    date: 'Date stamp',
  }),
  field('name', 'Signature text', 'text', '', { placeholder: 'Your name' }),
  field('date', 'Stamp date', 'date', today()),
  number('weight', 'Pen width (pt)', 2, 1, 16),
  number('size', 'Text size (pt)', 18, 6, 120),
  field('color', 'Ink color', 'color', '#143e90'),
];
export const note =
  'Draw on the page, or choose a name or date and tap to place it. This creates a visual signature without a digital certificate.';
export const brush = (o) => ({
  mode: o.mode,
  color: o.color,
  text: o.mode === 'date' ? o.date : o.name,
  size: o.mode === 'draw' ? o.weight : o.size,
});
export const run = (job) => applyInk(job, 'signed');
