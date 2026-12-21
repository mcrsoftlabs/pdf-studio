import { converted, sourceField } from '../recognition.js';
import { lib, result } from '../core.js';
import { choose, pages } from '../fields.js';
export const fields = [
  choose('cells', 'Split columns by', {
    gaps: 'Position and gaps',
    spaces: 'Spaces',
    line: 'One cell per line',
  }),
  sourceField,
  pages,
];
export const note =
  'One worksheet per page. Columns are inferred from text positions. Check the resulting cells before doing calculations.';
export async function run(job) {
  const x = await lib('xlsx.full.min.js', 'XLSX');
  const book = x.utils.book_new();
  const data = await converted(job);
  for (const [i, p] of data.entries()) {
    const rows = p.rows.map((r) =>
      job.options.cells === 'line'
        ? [r.text]
        : job.options.cells === 'spaces'
          ? r.text.split(/\s+/)
          : r.cells
    );
    const sheet = x.utils.aoa_to_sheet(rows);
    const widths = [];
    for (const row of rows)
      row.forEach(
        (v, j) => (widths[j] = { wch: Math.min(65, Math.max(widths[j]?.wch || 10, v.length + 2)) })
      );
    sheet['!cols'] = widths;
    x.utils.book_append_sheet(book, sheet, 'Sheet ' + (i + 1) + ' p' + (p.index + 1));
  }
  return result(
    job.file,
    'tables',
    'xlsx',
    x.write(book, { bookType: 'xlsx', type: 'array', compression: true }),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
