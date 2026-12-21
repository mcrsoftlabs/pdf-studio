import { connect } from '../editor/client.js';
import { parseRanges, LIMIT, zipLib, requireThat, result, toBlob, release } from '../core.js';
import { pages } from '../fields.js';
export const fields = [pages];
export const note =
  'Exports visible top-level image placements as PNG, including masks and rotation. Grouped drawings are excluded. Resolution is device-limited.';
export async function run(job) {
  const scope = new AbortController(),
    stop = () => scope.abort();
  job.signal.addEventListener('abort', stop, { once: true });
  const ask = connect(scope.signal);
  try {
    const { total } = await ask('open', { file: await job.file.arrayBuffer() });
    const Zip = await zipLib(),
      zip = new Zip(),
      ids = parseRanges(job.options.pages, total);
    let used = 0,
      n = 0,
      skipped = 0;
    for (const [k, index] of ids.entries()) {
      job.report('Reading images on page ' + (index + 1), k / ids.length);
      const { images } = await ask('pictures', { index });
      for (const o of images) {
        job.signal.throwIfAborted();
        let data;
        try {
          data = await ask('extractImage', { index, objectId: o.id, budget: LIMIT.pixels });
        } catch (e) {
          job.signal.throwIfAborted();
          skipped++;
          continue;
        }
        const c = document.createElement('canvas');
        c.width = data.width;
        c.height = data.height;
        try {
          c.getContext('2d').putImageData(
            new ImageData(new Uint8ClampedArray(data.pixels), c.width, c.height),
            0,
            0
          );
          const blob = await toBlob(c);
          requireThat((used += blob.size) < LIMIT.bytes, 'Choose fewer pages.');
          zip.file('page-' + (index + 1) + '-image-' + ++n + '.png', blob);
        } finally {
          release(c);
        }
      }
    }
    requireThat(n, 'No separate images found on the selected pages.');
    return result(
      job.file,
      'pictures',
      'zip',
      await zip.generateAsync({ type: 'blob' }),
      'application/zip',
      { message: n + ' PNG images · ' + skipped + ' skipped.' }
    );
  } finally {
    stop();
    job.signal.removeEventListener('abort', stop);
  }
}
