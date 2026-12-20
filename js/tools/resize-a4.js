import { choose, field } from '../fields.js';
import { printFields, sheets } from '../print-layout.js';
export const fields = [
  choose('orientation', 'A4 orientation', {
    auto: 'Match each page',
    portrait: 'Portrait',
    landscape: 'Landscape',
  }),
  field('noUpscale', 'Do not enlarge small pages', 'checkbox', false),
  ...printFields.slice(1),
];
export const note =
  'Fit selected pages proportionally on A4. Flatten annotations or forms first if needed.';
export const run = (job) => sheets(job, 'a4');
