import { requireThat } from '../core.js';
import { compose } from '../pages/compose.js';

export const note =
  'Choose PDFs to preview and arrange. Merge keeps the pages of each file together. Flatten form values first if needed.';
export const mount = async (ctx) => (await import('../pages/board.js')).mountBoard(ctx, 'merge', run);

export async function run(job) {
  requireThat(job.cards?.length > 1, 'Choose two or more PDFs to merge.');
  return compose(job, true);
}
