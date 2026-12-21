import { savePdf, flatten, openPdf } from '../core.js';
import { choose } from '../fields.js';
export const fields = [
  choose('action', 'Output', {
    clean: 'Remove hidden content • rebuild pages',
    forms: 'Flatten AcroForm fields only',
  }),
];
export const note =
  'Rebuild creates a new image-only PDF. Search, links, attachments, layers and signatures are lost. Check all visible content before sharing. Flattening fields alone keeps other content.';
export async function run(job) {
  if (job.options.action === 'forms') {
    const doc = await openPdf(job.file);
    doc.getForm().flatten({ updateFieldAppearances: false });
    return savePdf(job.file, 'flat', doc);
  }
  const out = await savePdf(job.file, 'clean', await flatten(job, { quality: 0.94, scale: 2 }));
  out.name = 'rebuilt.pdf';
  return out;
}
