import { flatten, savePdf, sizeOf } from '../core.js';
import { choose } from '../fields.js';
import { rewrite } from '../qpdf.js';
export const fields = [
  choose('level', 'Compression', {
    lossless: 'Lossless • keep text and forms',
    balanced: 'Balanced • image pages',
    strong: 'Smallest • image pages',
  }),
];
export const note =
  'Image modes flatten the PDF, including links, text and form controls. Use them for large scans.';
export async function run(job) {
  const level = job.options.level;
  const out =
    level === 'lossless'
      ? await rewrite(job, 'compress', 'compressed')
      : await savePdf(
          job.file,
          'compressed',
          await flatten(
            job,
            level === 'strong' ? { quality: 0.52, scale: 1.12 } : { quality: 0.76, scale: 1.75 }
          )
        );
  const delta = job.file.size - out.blob.size;
  if (delta <= 0) {
    out.blob = job.file.slice(0, job.file.size, 'application/pdf');
    out.message = 'This setting did not reduce the file. The download preserves your original.';
  } else
    out.message = 'Saved ' + sizeOf(delta) + ' (' + Math.round((100 * delta) / job.file.size) + '%).';
  return out;
}
