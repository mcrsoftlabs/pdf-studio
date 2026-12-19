import {
  withView,
  render,
  release,
  requireThat,
  savePdf,
  newPdf,
  canvasFor,
  addPicture,
  tick,
  LIMIT,
} from '../core.js';
import { choose } from '../fields.js';
export const fields = [
  choose('threshold', 'Sensitivity', { 16: 'High', 44: 'Balanced', 90: 'Low' }, '44'),
];
export const note =
  'Compare two PDFs page by page. The report highlights changed pixels in pink on the second document and lists text changes. Added or missing pages are flagged.';
export async function run(job) {
  requireThat(job.files.length === 2, 'Choose exactly two PDFs to compare.');
  return withView(job.files[0], (a) =>
    withView(job.files[1], async (b) => {
      const out = await newPdf(),
        log = [];
      const n = Math.max(a.numPages, b.numPages);
      requireThat(n <= LIMIT.pages, 'Compare the documents in smaller sections.');
      let used = 0;
      for (let i = 1; i <= n; i++) {
        job.report('Comparing page ' + i, (i - 1) / n);
        const original = i <= a.numPages ? await a.getPage(i) : null,
          revised = i <= b.numPages ? await b.getPage(i) : null;
        const items = [];
        for (const page of [original, revised]) if (page) items.push(await render(page, 1.5, 1400000));
        const { canvas, view } = items.at(-1),
          ctx = canvas.getContext('2d', { willReadFrequently: true });
        const w = canvas.width,
          h = canvas.height;
        let status = !original ? 'Page added' : !revised ? 'Page removed' : '';
        let diff = 0;
        if (!status) {
          const ref = items[0].canvas;
          if (ref.width !== w || ref.height !== h) status = 'Size changed. ';
          const temp = canvasFor(w, h),
            tc = temp.getContext('2d', { willReadFrequently: true });
          tc.drawImage(ref, 0, 0, w, h);
          const before = tc.getImageData(0, 0, w, h).data,
            current = ctx.getImageData(0, 0, w, h),
            d = current.data;
          for (let p = 0; p < d.length; p += 4) {
            if (
              Math.max(
                Math.abs(d[p] - before[p]),
                Math.abs(d[p + 1] - before[p + 1]),
                Math.abs(d[p + 2] - before[p + 2])
              ) > +job.options.threshold
            ) {
              diff++;
              d[p] = 255;
              d[p + 1] = Math.round(d[p + 1] * 0.42);
              d[p + 2] = 95;
            }
          }
          ctx.putImageData(current, 0, 0);
          release(temp);
          status += diff
            ? ((diff * 100) / (w * h)).toFixed(3) + '% of pixels changed'
            : 'No visual differences';
        }
        const content = async (p) =>
          p
            ? (await p.getTextContent()).items
                .map((t) => t.str)
                .join(' ')
                .trim()
                .replace(/\s+/g, ' ')
            : '';
        const t1 = await content(original),
          t2 = await content(revised);
        if (t1 !== t2) status += ' | Text changed';
        const title = 'Page ' + i + ' - ' + status;
        const info = await addPicture(out, canvas, view.width, view.height, 0.94);
        requireThat((used += info.length) < LIMIT.bytes, 'Compare fewer pages.');
        info.page.setSize(view.width, view.height + 29);
        info.page.drawText(title, {
          x: 8,
          y: view.height + 10,
          size: Math.min(10, (view.width - 12) / (title.length * 0.62)),
        });
        let first = 0;
        if (t1 !== t2) while (first < t1.length && t1[first] === t2[first]) first++;
        log.push(
          title +
            (t1 !== t2
              ? '\nFirst difference\n− ' +
                t1.slice(Math.max(0, first - 25), first + 145) +
                '\n+ ' +
                t2.slice(Math.max(0, first - 25), first + 145)
              : '')
        );
        items.forEach(({ canvas }) => release(canvas));
        original?.cleanup();
        revised?.cleanup();
        await tick();
      }
      return savePdf(job.file, 'comparison', out, { text: log.join('\n\n') });
    })
  );
}
