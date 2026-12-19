import { openPdf, savePdf, parseRanges } from '../core.js';
import { choose, pages } from '../fields.js';
export const fields = [
  choose('angle', 'Turn pages', { 90: '90° clockwise', 180: '180°', 270: '90° counterclockwise' }),
  pages,
];
export async function run({ file, options: o }) {
  const doc = await openPdf(file);
  for (const i of new Set(parseRanges(o.pages, doc.getPageCount()))) {
    const page = doc.getPage(i);
    page.setRotation(PDFLib.degrees((page.getRotation().angle + Number(o.angle)) % 360));
  }
  return savePdf(file, 'rotated', doc);
}
