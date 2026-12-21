import { openPdf, savePdf } from '../core.js';
import { field } from '../fields.js';
const names = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer'];
export const fields = [
  ...names.map((k) => field(k, k)),
  field('remove', 'Remove document Info and XMP instead', 'checkbox', false),
];
export const note =
  'Edit standard properties. XMP is removed when saving to prevent conflicting values. Use Flatten PDF to rebuild visible pages without embedded originals.';
export async function setup({ form, extra, stage, signal }) {
  await stage.ready;
  if (!stage.pdf) return;
  const [meta, permissions] = await Promise.all([
    stage.pdf.getMetadata(),
    stage.pdf.getPermissions(),
  ]);
  if (signal.aborted) return;
  for (const k of names) form.querySelector('[data-key="' + k + '"]').value = meta.info[k] || '';
  extra.className = 'pro-report';
  extra.textContent =
    'PDF ' +
    meta.info.PDFFormatVersion +
    ' · ' +
    stage.pdf.numPages +
    ' pages\nXMP: ' +
    (meta.metadata ? 'present' : 'none') +
    '\n' +
    (permissions === null
      ? 'No permission restrictions reported.'
      : Object.entries({
          Print: 4,
          Modify: 8,
          Copy: 16,
          Annotate: 32,
          Forms: 256,
          Accessibility: 512,
          Assemble: 1024,
          'High quality print': 2048,
        })
          .map(([k, v]) => k + ' · ' + (permissions.includes(v) ? 'Allowed' : 'Restricted'))
          .join('\n'));
}
export async function run(job) {
  const doc = await openPdf(job.file),
    ctx = doc.context,
    k = PDFLib.PDFName.of('Metadata');
  const ref = doc.catalog.get(k);
  if (ref instanceof PDFLib.PDFRef) ctx.delete(ref);
  doc.catalog.delete(k);
  if (job.options.remove) {
    if (ctx.trailerInfo.Info instanceof PDFLib.PDFRef) ctx.delete(ctx.trailerInfo.Info);
    delete ctx.trailerInfo.Info;
  } else
    for (const key of names)
      doc['set' + key](
        key === 'Keywords' ? job.options[key].split(',').map((v) => v.trim()) : job.options[key]
      );
  return savePdf(job.file, 'properties', doc);
}
