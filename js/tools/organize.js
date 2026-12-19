import { openPdf, newPdf, savePdf, parseRanges } from '../core.js';
import { field } from '../fields.js';
import { compose } from '../pages/compose.js';

export const fields = [
  field('pages', 'New page order', 'text', '', {
    placeholder: 'All pages',
    hint: 'Use 3, 1, 2, 2 to repeat page 2. Omit a page to remove it.',
  }),
];
export const note =
  'Add one or more PDFs. Preview each page, then drag to reorder, rotate, duplicate, or delete pages before saving.';
export const mount = async (ctx) =>
  (await import('../pages/board.js')).mountBoard(ctx, 'organize', run);

export async function run(job) {
  if (job.cards) return compose(job, false);
  // Saved workflows can still specify a page sequence without a visual session.
  const doc = await openPdf(job.file),
    out = await newPdf();
  const pages = parseRanges(job.options.pages, doc.getPageCount());
  for (const p of await out.copyPages(doc, pages)) out.addPage(p);
  return savePdf(job.file, 'organized', out);
}
