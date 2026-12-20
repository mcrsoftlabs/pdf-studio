import {
  imageCanvas,
  bytes,
  toBlob,
  newPdf,
  savePdf,
  release,
  requireThat,
  LIMIT,
  tick,
} from './core.js';
import { choose, quality } from './fields.js';
export const pictureSettings = [
  choose('paper', 'Paper size', {
    a4: 'A4 • auto orientation',
    letter: 'Letter • auto orientation',
    image: 'Match image',
  }),
  quality,
];
export async function pictures(job, process) {
  const pdf = await newPdf(),
    o = job.options;
  let used = 0;
  for (const [i, file] of job.files.entries()) {
    job.report('Processing image ' + (i + 1), i / job.files.length);
    const c = await imageCanvas(file);
    try {
      if (process) process(c, o, file);
      const data = await bytes(await toBlob(c, 'image/jpeg', +o.quality));
      requireThat((used += data.length) <= LIMIT.bytes, 'Use fewer images in this batch.');
      const image = await pdf.embedJpg(data);
      const fit = o.paper === 'image';
      let [w, h] = fit
        ? [c.width * 0.75, c.height * 0.75]
        : o.paper === 'letter'
          ? [612, 792]
          : [595.28, 841.89];
      if (!fit && c.width > c.height) [w, h] = [h, w];
      const page = pdf.addPage([w, h]),
        m = fit ? 0 : 18,
        scale = Math.min((w - 2 * m) / c.width, (h - 2 * m) / c.height);
      const width = c.width * scale,
        height = c.height * scale;
      page.drawImage(image, { x: (w - width) / 2, y: (h - height) / 2, width, height });
    } finally {
      release(c);
    }
    await tick();
  }
  return savePdf(job.file, process ? 'scan' : 'photos', pdf);
}
