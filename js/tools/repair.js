import { flatten, openPdf, savePdf } from '../core.js';
import { choose } from '../fields.js';
import { rewrite } from '../qpdf.js';

export const fields = [
  choose('mode', 'Recovery method', {
    rewrite: 'Rebuild structure',
    render: 'Recover visible pages as images',
  }),
];
export const note =
  'Rebuild damaged cross-references and streams. Image recovery keeps only renderable page content.';
export async function run(job) {
  if (job.options.mode === 'render')
    return savePdf(job.file, 'recovered', await flatten(job, { quality: 0.95, scale: 2 }));
  try {
    return await rewrite(job, 'repair', 'repaired');
  } catch (e) {
    job.signal.throwIfAborted();
    // If the trailer or startxref marker was lost, scan surviving indirect objects.
    job.report('Reconstructing the page tree…', 0.56);
    try {
      const recovered = await openPdf(job.file);
      recovered.getPages().forEach((page) => page.getSize());
      return await savePdf(job.file, 'recovered', recovered, {
        message: 'Rebuilt from surviving objects. Check each page before using this copy.',
      });
    } catch {
      throw e;
    }
  }
}
