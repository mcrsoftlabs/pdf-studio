import { paintMarks } from './stage.js';
import { applyLayers, requireThat } from './core.js';
export function applyInk(job, suffix) {
  const marks = job.marks;
  requireThat(marks?.length, 'Place a mark on the page before exporting.');
  return applyLayers(
    job,
    suffix,
    (c, v, i) =>
      paintMarks(
        c,
        v,
        marks.filter((m) => m.index === i)
      ),
    marks.map((m) => m.index)
  );
}
