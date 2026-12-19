import { lib, requireThat, mobile } from '../core.js';
import { choose, number } from '../fields.js';
import { printBlocks, checkPackage } from '../print.js';
export const fields = [
  choose('paper', 'Paper size', { wide: 'A4 landscape', a4: 'A4 portrait', letter: 'US Letter' }),
  choose('sheets', 'Worksheets', { all: 'All visible sheets', first: 'First visible sheet' }),
  number('cols', 'Columns per page', 8, 1, 16),
];
export const note =
  'Prints cell values in a paginated table. Wide sheets are divided into column groups. Formulas use saved results.';
export async function run(job) {
  const x = await lib('xlsx.full.min.js', 'XLSX');
  if (/\.xlsx$/i.test(job.file.name)) await checkPackage(job.file);
  const book = x.read(await job.file.arrayBuffer(), {
    type: 'array',
    cellHTML: false,
    cellFormula: false,
    bookVBA: false,
  });
  const blocks = [];
  let cells = 0;
  for (const [i, name] of book.SheetNames.entries()) {
    const sheet = book.Sheets[name];
    if (book.Workbook?.Sheets?.[i]?.Hidden || !sheet?.['!ref']) continue;
    const r = x.utils.decode_range(sheet['!ref']);
    cells += (r.e.c - r.s.c + 1) * (r.e.r - r.s.r + 1);
    requireThat(
      cells <= (mobile ? 25000 : 100000),
      'This sheet has too many cells. Trim unused rows and columns first.'
    );
    const data = x.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: false });
    for (let c = 0; c <= r.e.c - r.s.c; c += +job.options.cols) {
      const section = document.createElement('section'),
        title = document.createElement('h2'),
        table = document.createElement('table');
      title.textContent = name + (c ? ' (continued)' : '');
      for (const [i, row] of data.entries()) {
        const tr = table.insertRow();
        for (const value of row.slice(c, c + Number(job.options.cols))) {
          const td = document.createElement(i ? 'td' : 'th');
          td.textContent = value;
          tr.append(td);
        }
      }
      section.append(title, table);
      blocks.push(section);
    }
    if (job.options.sheets === 'first') break;
  }
  return printBlocks(job, blocks);
}
