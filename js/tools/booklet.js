import { choose, field } from '../fields.js';
import { printFields, sheets } from '../print-layout.js';
export const fields = [
  choose('binding', 'Binding', { left: 'Left to right', right: 'Right to left' }),
  field('fold', 'Show fold guide', 'checkbox', false),
  ...printFields,
];
export const note =
  'Folded booklet with blank padding. Print double-sided, flip on short edge. Flatten annotations or forms first.';
export const run = (job) => sheets(job, 'booklet');
