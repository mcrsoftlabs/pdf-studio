import { rewrite } from '../qpdf.js';
import { field } from '../fields.js';
export const fields = [
  field('password', 'Current password', 'password', '', {
    hint: 'Leave blank for a PDF with an empty open password.',
  }),
];
export const note =
  'Use the password of a document you are allowed to unlock. The new file will have no encryption.';
export const run = (job) => rewrite(job, 'unlock', 'unlocked');
