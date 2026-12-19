import { lib, result, eachPage, LIMIT, requireThat } from '../core.js';
import { pages, quality, choose } from '../fields.js';
export const fields = [
  choose('shape', 'Slide size', { auto: 'Fit first page', wide: 'Widescreen 16∶9' }),
  quality,
  pages,
];
export const note = 'One image per slide preserves page appearance. Text and shapes are flattened.';
export async function run(job) {
  const Pptx = await lib('pptxgen.bundle.js', 'PptxGenJS');
  const deck = new Pptx();
  let width = 13.333,
    height = 7.5,
    total = 0;
  await eachPage(
    job,
    async ({ canvas, i, view }) => {
      if (!i) {
        if (job.options.shape === 'auto') {
          width = (10 * view.width) / Math.max(view.width, view.height);
          height = (10 * view.height) / Math.max(view.width, view.height);
        }
        deck.defineLayout({ name: 'DOCUMENT', width, height });
        deck.layout = 'DOCUMENT';
      }
      const s = Math.min(width / view.width, height / view.height);
      const w = view.width * s,
        h = view.height * s;
      const data = canvas.toDataURL('image/jpeg', +job.options.quality);
      requireThat((total += data.length) < LIMIT.bytes, 'Select fewer slides or reduce quality.');
      deck.addSlide().addImage({ data, x: (width - w) / 2, y: (height - h) / 2, w, h });
    },
    { scale: 2 }
  );
  return result(
    job.file,
    'slides',
    'pptx',
    await deck.write({ outputType: 'blob' }),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
}
