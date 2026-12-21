import { lib, url, eachPage, requireThat, mobile } from './core.js';
import { extract, linesOf } from './text.js';
import { choose } from './fields.js';
export const sourceField = choose('source', 'Read text from', {
  auto: 'Automatic • OCR empty pages',
  native: 'PDF text only',
  'eng+mal': 'OCR • English + Malayalam',
  eng: 'OCR • English',
  mal: 'OCR • Malayalam',
});
export function wordsOf(data) {
  return (data.blocks || [])
    .flatMap((b) => b.paragraphs || [])
    .flatMap((p) => p.lines || [])
    .flatMap((l) => l.words || [])
    .filter((w) => w.text.trim());
}
export async function converted(job) {
  const source = job.options.source || 'auto';
  if (source === 'native') return extract(job);
  const rows = source === 'auto' ? await extract(job, job.file, true) : [];
  const ids = rows.filter((p) => !p.text.trim()).map((p) => p.index + 1);
  if (source === 'auto' && !ids.length) return rows;
  const T = await lib('tesseract/tesseract.min.js', 'Tesseract'),
    path = url('lib/tesseract/');
  const worker = await T.createWorker(source === 'auto' ? 'eng+mal' : source, T.OEM.LSTM_ONLY, {
    workerPath: path + 'worker.min.js',
    workerBlobURL: false,
    langPath: path,
    corePath: path,
    cacheMethod: 'none',
    gzip: true,
    errorHandler: () => {},
  });
  const stop = () => worker.terminate();
  job.signal.addEventListener('abort', stop, { once: true });
  const result = [];
  let chars = 0;
  try {
    await eachPage(
      job,
      async ({ index, canvas, view, i, total }) => {
        job.report('Recognizing page ' + (index + 1), i / total);
        const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
        requireThat(
          (chars += data.text.length) < (mobile ? 2500000 : 9000000),
          'Select fewer pages for OCR.'
        );
        const scale = view.width / canvas.width;
        const lines = linesOf(
          wordsOf(data).map(({ text, bbox: b }) => ({
            str: text,
            transform: [1, 0, 0, 1, b.x0 * scale, view.height - b.y1 * scale],
            width: (b.x1 - b.x0) * scale,
            height: (b.y1 - b.y0) * scale,
          }))
        );
        result.push({ index, rows: lines, text: data.text });
      },
      { scale: 200 / 72, range: ids.length ? ids.join(',') : job.options.pages }
    );
  } finally {
    job.signal.removeEventListener('abort', stop);
    await stop();
  }
  const final = source === 'auto' ? rows.map((p) => (p.text.trim() ? p : result.shift())) : result;
  requireThat(
    final.some((p) => p?.rows.length),
    'No text recognized. Try a different OCR language.'
  );
  return final;
}
