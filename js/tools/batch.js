import { zipLib, LIMIT, errorText, requireThat, tick } from '../core.js';
import { choose, pages } from '../fields.js';
import { loadTool } from '../catalog.js';
import { sourceField } from '../recognition.js';
export const fields = [
  choose('format', 'Convert each PDF to', {
    'pdf-to-word': 'Word',
    'pdf-to-excel': 'Excel',
    'pdf-to-jpg': 'JPG pages',
    'pdf-to-markdown': 'Markdown',
    ocr: 'OCR text',
    'extract-images': 'Embedded pictures',
  }),
  sourceField,
  pages,
];
export const note =
  'One local ZIP. Page ranges apply to every PDF. Recognition mode applies to Word and Excel. OCR text always uses recognition.';
export async function run(job) {
  const { format, source, pages } = job.options;
  requireThat(Object.keys(fields[0].values).includes(format), 'Choose a format.');
  const tool = await loadTool(format),
    Zip = await zipLib(),
    zip = new Zip(),
    log = [];
  let n = 0,
    total = 0;
  for (const [i, file] of job.files.entries()) {
    job.signal.throwIfAborted();
    try {
      const options = {
        ...Object.fromEntries(tool.fields.map((f) => [f.key, f.value])),
        source,
        pages,
        output: 'txt',
        lang: ['eng', 'mal'].includes(source) ? source : 'eng+mal',
      };
      const out = await tool.run({
        ...job,
        file,
        files: [file],
        options,
        report: (m, p = 0) =>
          job.report(i + 1 + ' / ' + job.files.length + ' · ' + m, (i + p) / job.files.length),
      });
      requireThat(out.blob.size + total < LIMIT.bytes, 'Output memory limit. Convert separately.');
      total += out.blob.size;
      zip.file(String(i + 1).padStart(3, '0') + '-' + out.name, out.blob);
      n++;
    } catch (e) {
      job.signal.throwIfAborted();
      log.push(file.name + ' · ' + errorText(e));
    }
    await tick();
  }
  requireThat(n, log.join('\n') || 'No output.');
  if (log.length) zip.file('skipped.txt', log.join('\n'));
  return {
    name: 'PDF-Studio-conversions.zip',
    blob: await zip.generateAsync({ type: 'blob' }),
    message: n + ' converted · ' + log.length + ' skipped.',
  };
}
