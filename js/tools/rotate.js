import { openPdf, savePdf, parseRanges } from '../core.js';
import { choose, pages } from '../fields.js';
import { turn } from '../pages/compose.js';

export const fields = [
  choose('angle', 'Turn pages', { 90: '90° clockwise', 180: '180°', 270: '90° counterclockwise' }),
  pages,
];
export const note =
  'Select pages to turn left, right, or upside down. Check the preview before saving.';
export const mount = async (ctx) => (await import('../pages/board.js')).mountBoard(ctx, 'rotate', run);

export async function run({ file, options, cards }) {
  const doc = await openPdf(file);
  if (cards) {
    for (const card of cards) turn(doc.getPage(card.page - 1), card.angle);
  } else {
    for (const i of new Set(parseRanges(options.pages, doc.getPageCount())))
      turn(doc.getPage(i), Number(options.angle));
  }
  return savePdf(file, 'rotated', doc);
}
