import { newPdf, openPdf, savePdf, requireThat, tick } from '../core.js';
export const note =
  'Add at least two PDFs. Use the arrows to set their order. Save important form values as flat pages first.';
export async function run({ files, file, report }) {
  requireThat(files.length > 1, 'Choose two or more PDF files.');
  const out = await newPdf();
  for (const [i, f] of files.entries()) {
    report('Merging file ' + (i + 1), i / files.length);
    const src = await openPdf(f);
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
    await tick();
  }
  return savePdf(file, 'merged', out);
}
