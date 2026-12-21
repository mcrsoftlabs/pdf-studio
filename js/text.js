import { parseRanges, withView, requireThat, tick, mobile } from './core.js';
// PDF text is positioned glyph runs. Group close baselines, then estimate cell gaps.
export function linesOf(items) {
  const sorted = items
    .filter((t) => t.str?.trim())
    .map((t) => ({
      s: t.str,
      x: t.transform[4],
      y: t.transform[5],
      w: t.width,
      h: Math.max(1, t.height || Math.hypot(t.transform[2], t.transform[3])),
    }))
    .sort((a, b) => b.y - a.y);
  const rows = [];
  for (const item of sorted) {
    const row = rows.at(-1);
    if (!row || Math.abs(item.y - row.y) > Math.max(2, item.h * 0.35))
      rows.push({ y: item.y, items: [item] });
    else row.items.push(item);
  }
  return rows.map((row) => {
    let cells = [],
      last;
    for (const t of row.items.sort((a, b) => a.x - b.x)) {
      const gap = last ? t.x - last.x - last.w : 0;
      if (!last || gap > Math.max(7, t.h * 0.9)) cells.push(t.s);
      else cells[cells.length - 1] += (gap > t.h * 0.12 ? ' ' : '') + t.s;
      last = t;
    }
    cells = cells.flatMap((s) => s.trim().split(/\s{3,}|\t/));
    return {
      left: row.items[0].x,
      y: row.y,
      cells,
      text: cells.join('    '),
      size: row.items.reduce((n, t) => Math.max(n, t.h), 0),
    };
  });
}
export async function extract(job, file = job.file, allowEmpty = false) {
  return withView(file, async (pdf) => {
    const pages = [],
      indices = parseRanges(job.options.pages, pdf.numPages);
    let n = 0;
    for (const [i, index] of indices.entries()) {
      job.report('Reading page ' + (index + 1), i / indices.length);
      const page = await pdf.getPage(index + 1);
      const rows = linesOf((await page.getTextContent()).items);
      const text = rows.map((r) => r.text).join('\n');
      n += text.length;
      requireThat(n < (mobile ? 2500000 : 9000000), 'Select fewer pages for text extraction.');
      pages.push({ rows, index, text });
      page.cleanup();
      await tick();
    }
    requireThat(n || allowEmpty, 'No readable text found. Use OCR PDF on scanned pages first.');
    return pages;
  });
}
export function chunks(text, limit = 2400) {
  const parts = [];
  while (text.length > limit) {
    const s = text.slice(0, limit);
    let i = Math.max(s.lastIndexOf('\n'), s.lastIndexOf('. '), s.lastIndexOf(' '));
    if (i < limit * 0.5) i = limit - 1;
    parts.push(text.slice(0, i + 1));
    text = text.slice(i + 1);
  }
  if (text) parts.push(text);
  return parts;
}
