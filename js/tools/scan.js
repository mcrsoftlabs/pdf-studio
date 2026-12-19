import { pictures, pictureSettings } from '../pictures.js';
import { choose, number } from '../fields.js';
export const fields = [
  choose('filter', 'Scan filter', {
    document: 'Black and white',
    gray: 'Grayscale',
    color: 'Original color',
  }),
  number('threshold', 'Black and white threshold', 156, 10, 245),
  ...pictureSettings,
];
export const note =
  'Use the camera on a supported phone or add existing photos. Adjust the threshold to keep faint writing legible.';
export const run = (job) =>
  pictures(job, (canvas, o) => {
    if (o.filter === 'color') return;
    const ctx = canvas.getContext('2d'),
      image = ctx.getImageData(0, 0, canvas.width, canvas.height),
      d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = d[i + 1] = d[i + 2] = o.filter === 'gray' ? gray : gray < o.threshold ? 0 : 255;
    }
    ctx.putImageData(image, 0, 0);
  });
