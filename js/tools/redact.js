import { flatten, savePdf, requireThat } from '../core.js';
import { paintMarks } from '../stage.js';
export const note =
  'Drag black boxes over sensitive content. Cover the full area and inspect each page. Export creates a fresh image-only document with no original text, attachments or forms.';
export const brush = () => ({ mode: 'redact' });
export async function run(job) {
  requireThat(job.marks.length, 'Draw a redaction box first.');
  const doc = await flatten(job, {
    quality: 1,
    scale: 2,
    paint: ({ canvas, view, index }) => {
      paintMarks(
        canvas,
        view,
        job.marks.filter((m) => m.index === index)
      );
    },
  });
  const out = await savePdf(job.file, 'redacted', doc);
  out.name = 'redacted.pdf';
  return out;
}
