import { applyInk } from '../ink.js';
import { field, choose, number } from '../fields.js';
export const fields = [
  choose('mode', 'Action', { text: 'Add text', draw: 'Draw', highlight: 'Highlight' }),
  field('text', 'Text to place', 'textarea', '', { placeholder: 'Enter your text' }),
  number('size', 'Text size (pt)', 16, 5, 150),
  number('weight', 'Pen width (pt)', 2, 1, 45),
  field('color', 'Ink color', 'color', '#212a45'),
];
export const note =
  'Tap to place new text. Drag for ink or a yellow highlight. Existing PDF text remains in place.';
export const brush = (o) => ({ ...o, size: o.mode === 'draw' ? o.weight : o.size });
export const run = (job) => applyInk(job, 'edited');
