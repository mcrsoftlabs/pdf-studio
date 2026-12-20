// Reuse PDF objects instead of exporting the rendered thumbnails. Each input
// is opened once, even if pages from different files have been interleaved.
import { newPdf, openPdf, savePdf, requireThat, tick } from '../core.js';

export function turn(page, angle) {
  if (angle) page.setRotation(PDFLib.degrees((page.getRotation().angle + angle + 360) % 360));
}

export async function compose({ cards, file, signal, report, extract }, wholeFiles) {
  requireThat(cards?.length, 'Add at least one page.');
  const output = await newPdf();
  const sources = new Map();
  const result = [];
  for (const card of cards) {
    if (!sources.has(card.source)) sources.set(card.source, []);
    const length = wholeFiles ? card.source.count : 1;
    for (let i = 0; i < length; i++) {
      sources
        .get(card.source)
        .push({ index: wholeFiles ? i : card.page - 1, angle: card.angle, at: result.length });
      result.push(null);
    }
  }
  let done = 0;
  for (const [source, entries] of sources) {
    signal?.throwIfAborted();
    report('Copying PDF ' + ++done + ' of ' + sources.size, (done - 1) / sources.size);
    const doc = await openPdf(source.file);
    const copies = await output.copyPages(
      doc,
      entries.map((e) => e.index)
    );
    copies.forEach((page, i) => {
      const entry = entries[i];
      turn(page, entry.angle);
      result[entry.at] = page;
    });
    await tick();
  }
  for (const page of result) output.addPage(page);
  signal?.throwIfAborted();
  report('Saving ' + result.length + ' pages…', 0.97);
  return savePdf(file, wholeFiles ? 'merged' : extract ? 'extracted' : 'organized', output);
}
