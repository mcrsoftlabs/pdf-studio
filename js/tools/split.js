import {
  newPdf,
  openPdf,
  savePdf,
  parseRanges,
  zipLib,
  result,
  requireThat,
  base,
  LIMIT,
  tick,
} from '../core.js';
import { choose, pages } from '../fields.js';
export const note =
  'Preview your pages. Select pages for a single PDF, separate PDFs, or custom groups.';
export const mount = async (ctx) => (await import('../pages/board.js')).mountBoard(ctx, 'split', run);
export const fields = [
  choose('mode', 'Output', {
    each: 'One file per page (ZIP)',
    single: 'Extract as one PDF',
    ranges: 'One file per comma group (ZIP)',
  }),
  pages,
];
export async function run({ file, options: o, report }) {
  const pdf = await openPdf(file);
  const parse = (s) => parseRanges(s, pdf.getPageCount());
  async function extract(indices) {
    const out = await newPdf();
    for (const page of await out.copyPages(pdf, indices)) out.addPage(page);
    return out;
  }
  if (o.mode === 'single') return savePdf(file, 'extracted', await extract(parse(o.pages)));
  const groups =
    o.mode === 'ranges'
      ? (o.pages || 'all').split(',').map((s) => {
          requireThat(s.trim(), 'Enter a range for each group.');
          return parse(s);
        })
      : parse(o.pages).map((n) => [n]);
  requireThat(groups.length <= LIMIT.pages, 'Choose fewer output files per batch.');
  const Zip = await zipLib(),
    zip = new Zip();
  let used = 0;
  for (const [i, group] of groups.entries()) {
    report('Extracting group ' + (i + 1), i / groups.length);
    const data = await (await extract(group)).save();
    requireThat((used += data.length) <= LIMIT.bytes, 'Select fewer pages to fit in memory.');
    zip.file(base(file) + '-' + String(i + 1).padStart(3, '0') + '.pdf', data);
    await tick();
  }
  return result(file, 'split', 'zip', await zip.generateAsync({ type: 'blob' }), 'application/zip');
}
