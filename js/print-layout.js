import { openPdf, newPdf, savePdf, parseRanges, tick, requireThat } from './core.js';
import { choose, number, pages } from './fields.js';
export const printFields = [
  choose('sheet', 'Sheet size', { a4: 'A4', letter: 'Letter' }),
  number('margin', 'Margin (mm)', 6, 0, 40),
  pages,
];
export function impose(ids, mode, o) {
  if (mode === 'booklet') {
    const padded = ids.slice();
    while (padded.length % 4) padded.push(null);
    const rows = [];
    for (let l = 0, r = padded.length - 1; l < r; l += 2, r -= 2) {
      rows.push([padded[r], padded[l]], [padded[l + 1], padded[r - 1]]);
    }
    return o.binding === 'right' ? rows.map((r) => r.reverse()) : rows;
  }
  const k = mode === 'nup' ? Number(o.count) : 1;
  requireThat([1, 2, 4, 6, 9].includes(k), 'Invalid sheet layout.');
  const rows = [];
  for (let i = 0; i < ids.length; i += k) rows.push(ids.slice(i, i + k));
  return rows;
}
// Map the original crop box to the printed cell in displayed orientation.
function box(p) {
  const { x, y, width: w, height: h } = p.getCropBox(),
    r = ((p.getRotation().angle % 360) + 360) % 360;
  return { x, y, w, h, r, W: r % 180 ? h : w, H: r % 180 ? w : h };
}
export async function sheets(job, mode) {
  const { file, options: o } = job,
    src = await openPdf(file),
    out = await newPdf();
  const rows = impose(parseRanges(o.pages, src.getPageCount()), mode, o);
  const k = mode === 'booklet' ? 2 : mode === 'nup' ? +o.count : 1;
  const cols = k >= 6 ? 3 : k === 1 ? 1 : 2,
    lines = k / cols;
  const margin = (o.margin * 72) / 25.4,
    gap = ((o.gap || 0) * 72) / 25.4;
  const embeds = new Map();
  for (const [i, items] of rows.entries()) {
    job.report('Laying out sheet side ' + (i + 1) + ' / ' + rows.length, i / rows.length);
    let [w, h] = o.sheet === 'letter' ? [612, 792] : [595.276, 841.89];
    if (
      k === 2 ||
      k === 6 ||
      (k === 1 &&
        (o.orientation === 'landscape' ||
          (o.orientation === 'auto' &&
            box(src.getPage(items[0])).W > box(src.getPage(items[0])).H)))
    )
      [w, h] = [h, w];
    const page = out.addPage([w, h]);
    const cw = (w - 2 * margin - gap * (cols - 1)) / cols,
      ch = (h - 2 * margin - gap * (lines - 1)) / lines;
    requireThat(cw > 10 && ch > 10, 'Reduce margins or gutter.');
    for (const [j, id] of items.entries()) {
      if (id == null) continue;
      const p = src.getPage(id),
        { x, y, w: pw, h: ph, r, W, H } = box(p);
      const left = margin + (j % cols) * (cw + gap),
        bottom = h - margin - ch - Math.floor(j / cols) * (ch + gap);
      if (o.frame)
        page.drawRectangle({
          x: left,
          y: bottom,
          width: cw,
          height: ch,
          borderWidth: 0.5,
          borderColor: PDFLib.rgb(0.74, 0.74, 0.74),
        });
      if (!p.node.Contents()) continue;
      if (!embeds.has(id))
        embeds.set(id, await out.embedPage(p, { left: x, bottom: y, right: x + pw, top: y + ph }));
      const s = Math.min(cw / W, ch / H, o.noUpscale ? 1 : Infinity);
      page.drawPage(embeds.get(id), {
        x: left + (cw - W * s) / 2 + ([180, 270].includes(r) ? W * s : 0),
        y: bottom + (ch - H * s) / 2 + ([90, 180].includes(r) ? H * s : 0),
        xScale: s,
        yScale: s,
        rotate: PDFLib.degrees(-r),
      });
    }
    if (mode === 'booklet' && o.fold)
      page.drawLine({
        start: { x: w / 2, y: 0 },
        end: { x: w / 2, y: h },
        color: PDFLib.rgb(0.72, 0.72, 0.72),
        thickness: 0.4,
        dashArray: [3, 6],
      });
    await tick();
  }
  return savePdf(file, mode, out, {
    message:
      mode === 'booklet'
        ? 'Print landscape at actual size, double-sided, flip on short edge. Blank sides are padded automatically.'
        : 'Check the print preview. Interactive fields and annotations are not copied.',
  });
}
