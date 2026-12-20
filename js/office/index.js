import {
  openPdf,
  savePdf,
  requireThat,
  bytes,
  toBlob,
  release,
  tick,
  parseRanges,
  LIMIT,
} from '../core.js';

export async function headings(pdf, range, signal, progress) {
  const ids = [...new Set(parseRanges(range, pdf.numPages))];
  requireThat(ids.length <= LIMIT.pages, 'Choose a shorter page range.');
  const rows = [];
  for (const i of ids) {
    signal.throwIfAborted();
    progress('Reading page ' + (i + 1) + '…');
    const page = await pdf.getPage(i + 1),
      text = await page.getTextContent();
    const parts = [];
    let start;
    for (const item of text.items) {
      if (!item.str?.trim()) {
        if (item.hasEOL && parts.length) break;
        continue;
      }
      const [a, b, , , x, y] = item.transform;
      if (!start) start = { a, b, x, y };
      const scale = Math.hypot(start.a, start.b) || 1;
      const distance = Math.abs((y - start.y) * start.a - (x - start.x) * start.b) / scale;
      if (distance > Math.max(2, scale * 0.45)) break;
      parts.push(item.str.trim());
      if (item.hasEOL || parts.length >= 10) break;
    }
    rows.push(
      i + 1 + ' | ' + (parts.join(' ').replace(/\s+/g, ' ').slice(0, 95) || 'Page ' + (i + 1))
    );
    await tick();
  }
  return rows.join('\n');
}
export async function indexPDF(job) {
  const doc = await openPdf(job.file),
    o = job.options,
    original = doc.getPages();
  const lines = o.entries
    .trim()
    .split(/\r?\n/)
    .filter((s) => s.trim());
  requireThat(
    lines.length && lines.length <= LIMIT.pages,
    'Enter index rows or generate them from the PDF.'
  );
  const entries = lines.map((line, i) => {
    const match = /^\s*(\d+)\s*\|\s*(.+)$/.exec(line);
    requireThat(
      match && match[2].trim() && +match[1] > 0 && +match[1] <= original.length,
      'Check index row ' + (i + 1) + '. Use original page | Title.'
    );
    return { page: +match[1], title: match[2].trim() };
  });
  const per = 23,
    count = Math.ceil(entries.length / per);
  const { rgb, PDFName } = PDFLib;
  const normal = await doc.embedFont('Helvetica'),
    bold = await doc.embedFont('Helvetica-Bold');
  const ink = rgb(0.12, 0.16, 0.26),
    blue = rgb(0.23, 0.24, 0.66);
  async function text(page, value, x, y, size, max, strong = false) {
    const font = strong ? bold : normal;
    if (/^[ -~]+$/.test(value)) {
      size = Math.min(size, (size * max) / font.widthOfTextAtSize(value, size));
      requireThat(size >= 7, 'Shorten this heading: ' + value.slice(0, 35));
      page.drawText(value, { x, y, size, font, color: ink });
      return;
    }
    const c = document.createElement('canvas');
    c.width = Math.round(max * 3);
    c.height = Math.round(size * 6);
    const ctx = c.getContext('2d');
    ctx.scale(3, 3);
    ctx.fillStyle = '#1f2942';
    ctx.font = size + 'px OfficeMeera, Inter, sans-serif';
    requireThat(
      ctx.measureText(value).width < max * 1.9,
      'Shorten this heading: ' + value.slice(0, 35)
    );
    ctx.fillText(value, 0, size * 1.3, max);
    const img = await doc.embedPng(await bytes(await toBlob(c)));
    page.drawImage(img, { x, y: y - size * 0.7, width: max, height: size * 2 });
    release(c);
  }
  for (let k = 0; k < count; k++) {
    job.report('Adding index sheet ' + (k + 1), k / count);
    const sheet = doc.insertPage(k, [595.28, 841.89]);
    const links = doc.context.obj([]);
    sheet.node.set(PDFName.of('Annots'), links);
    await text(sheet, o.heading.trim() || 'Index', 42, 770, 26, 508, true);
    const label = (value, x, y) =>
      sheet.drawText(value, { x, y, font: bold, size: 10, color: blue });
    label('NO.', 42, 727);
    label('DESCRIPTION', 88, 727);
    label('PAGE', 510, 727);
    for (const [j, entry] of entries.slice(k * per, (k + 1) * per).entries()) {
      const y = 699 - j * 28;
      label(String(k * per + j + 1), 42, y);
      await text(sheet, entry.title, 88, y, 12, 405);
      label(String(entry.page + count), 516, y);
      sheet.drawLine({
        start: { x: 42, y: y - 10 },
        end: { x: 550, y: y - 10 },
        thickness: 0.5,
        color: rgb(0.86, 0.88, 0.93),
      });
      links.push(
        doc.context.register(
          doc.context.obj({
            Type: 'Annot',
            Subtype: 'Link',
            Rect: [40, y - 9, 550, y + 16],
            Border: [0, 0, 0],
            Dest: [original[entry.page - 1].ref, PDFName.of('Fit')],
          })
        )
      );
    }
    label('INDEX   /   ' + (k + 1) + ' OF ' + count, 42, 37);
    await tick();
  }
  return savePdf(job.file, 'indexed', doc, {
    message:
      'Added ' +
      count +
      ' index page(s). Page numbers include the index. Use a link-aware PDF viewer to follow entries.',
  });
}
