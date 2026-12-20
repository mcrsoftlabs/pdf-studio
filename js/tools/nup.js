import { choose, field, number } from '../fields.js';
import { printFields, sheets } from '../print-layout.js';
export const fields = [
  choose('count', 'Pages per side', { 2: '2 pages', 4: '4 pages', 6: '6 pages', 9: '9 pages' }),
  number('gap', 'Gutter (mm)', 3, 0, 20),
  field('frame', 'Page borders', 'checkbox', false),
  ...printFields,
];
export const note =
  'Arrange pages left to right for printing. Flatten annotations or forms first if needed.';
export const run = (job) => sheets(job, 'nup');
