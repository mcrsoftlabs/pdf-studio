import { eachPage, toBlob, zipLib, result, base, requireThat, LIMIT } from '../core.js';
import { quality, pages, choose } from '../fields.js';
export const fields = [
  choose('dpi', 'Resolution', { 96: '96 dpi', 144: '144 dpi', 216: '216 dpi' }, '144'),
  quality,
  pages,
];
export const note = 'A single page downloads as a JPG. Multiple pages are packaged in a ZIP.';
export async function run(job) {
  const Zip = await zipLib(),
    zip = new Zip();
  let single,
    used = 0;
  await eachPage(
    job,
    async ({ canvas, index, i, total }) => {
      const blob = await toBlob(canvas, 'image/jpeg', +job.options.quality);
      requireThat((used += blob.size) < LIMIT.bytes, 'Select fewer pages or reduce the quality.');
      if (total === 1) single = blob;
      else
        zip.file(
          base(job.file) + '-' + String(i + 1).padStart(3, '0') + '-p' + (index + 1) + '.jpg',
          blob
        );
    },
    { scale: +job.options.dpi / 72 }
  );
  if (single) return result(job.file, 'page', 'jpg', single, 'image/jpeg');
  return result(
    job.file,
    'images',
    'zip',
    await zip.generateAsync({ type: 'blob' }),
    'application/zip'
  );
}
