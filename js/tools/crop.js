import { openPdf, savePdf, requireThat, withView } from '../core.js';
import { pdfRect } from '../stage.js';
import { field } from '../fields.js';
export const fields = [field('all', 'Apply the last selection to every page', 'checkbox', false)];
export const note =
  'Drag a box around the area to keep. The last box on each page is used. Cropping hides content. Use Redact PDF to remove it.';
export const brush = () => ({ mode: 'crop' });
export async function run({ marks, file, options, report }) {
  requireThat(marks.length, 'Draw a box on the preview first.');
  const pdf = await openPdf(file);
  const map = new Map(marks.map((m) => [m.index, m]));
  await withView(file, async (viewer) => {
    for (const i of pdf.getPageIndices()) {
      const mark = options.all ? marks.at(-1) : map.get(i);
      if (!mark) continue;
      report('Cropping page ' + (i + 1), i / pdf.getPageCount());
      const view = (await viewer.getPage(i + 1)).getViewport({ scale: 1 });
      pdf.getPage(i).setCropBox(...pdfRect(view, mark));
    }
  });
  return savePdf(file, 'cropped', pdf);
}
