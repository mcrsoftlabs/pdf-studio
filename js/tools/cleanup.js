import {
  render,
  release,
  requireThat,
  tick,
  openPdf,
  newPdf,
  savePdf,
  LIMIT,
  errorText,
} from '../core.js';
import { field, choose } from '../fields.js';
export const fields = [
  field('blank', 'Find blank pages', 'checkbox', true),
  field('duplicates', 'Find duplicate pages', 'checkbox', true),
  choose('noise', 'Blank page sensitivity', {
    strict: 'Strict • white pages',
    scan: 'Scan • tolerate small specks',
  }),
];
export const note =
  'Check the suggested removals in the preview. Visual duplicates can have different hidden content. The first copy is kept.';
const reviewed = new WeakMap();
export function setup({ file, form, extra, stage, signal }) {
  extra.innerHTML =
    '<button class="subtle full" id="analyze-pages">Find pages</button><p role="status"></p><div class="review-pages"></div>';
  const check = extra.querySelector('button'),
    status = extra.querySelector('p'),
    list = extra.lastChild;
  const input = (k) => form.querySelector('[data-key="' + k + '"]');
  const reset = () => {
    reviewed.delete(file);
    list.replaceChildren();
    status.textContent = 'Select Find pages to review possible removals.';
  };
  reset();
  form.onchange = (e) => {
    if (e.target.dataset.key) reset();
  };
  check.onclick = async () => {
    reset();
    check.disabled = true;
    const settings = [input('blank'), input('duplicates'), input('noise')];
    settings.forEach((i) => (i.disabled = true));
    try {
      await stage.ready;
      const pdf = stage.pdf;
      requireThat(pdf && pdf.numPages <= LIMIT.pages, 'Choose a smaller readable PDF.');
      requireThat(
        input('blank').checked || input('duplicates').checked,
        'Enable a detection option.'
      );
      const found = [],
        seen = new Map();
      for (let n = 1; n <= pdf.numPages; n++) {
        signal.throwIfAborted();
        status.textContent = 'Checking page ' + n + ' / ' + pdf.numPages;
        const p = await pdf.getPage(n),
          v = p.getViewport({ scale: 1 });
        const { canvas } = await render(
          p,
          Math.min(2, 1100 / Math.max(v.width, v.height)),
          1200000
        );
        try {
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let ink = 0;
          const scan = input('noise').value === 'scan',
            limit = scan ? 235 : 252;
          for (let i = 0; i < data.length; i += 4)
            if (Math.min(data[i], data[i + 1], data[i + 2]) < limit) ink++;
          const annotations = await p.getAnnotations();
          if (annotations.length) continue;
          const words = (await p.getTextContent()).items
            .map((t) => t.str || '')
            .join('')
            .trim();
          let reason = '';
          if (input('blank').checked && !words && ink <= (scan ? data.length * 0.00005 : 0))
            reason = ink ? 'Possible blank' : 'Blank';
          if (input('duplicates').checked) {
            const hash = Array.from(
              new Uint8Array(await crypto.subtle.digest('SHA-256', data))
            ).join('.');
            const key = [v.width, v.height, hash, words].join('|');
            if (!reason && seen.has(key)) reason = 'Copy of ' + seen.get(key);
            else if (!seen.has(key)) seen.set(key, n);
          }
          if (reason) found.push({ n, reason });
        } finally {
          release(canvas);
          p.cleanup();
        }
        await tick();
      }
      const removed = new Set();
      const update = () => {
        status.textContent = found.length
          ? removed.size +
            ' selected for removal · ' +
            (pdf.numPages - removed.size) +
            ' kept. Select a page number to preview.'
          : 'No candidates found.';
      };
      for (const { n, reason } of found) {
        const row = document.createElement('div');
        row.className = 'row';
        const pick = document.createElement('input');
        pick.type = 'checkbox';
        pick.setAttribute('aria-label', 'Remove page ' + n);
        if (reason !== 'Possible blank' && removed.size < pdf.numPages - 1) {
          removed.add(n);
          pick.checked = true;
        }
        pick.onchange = () => {
          if (pick.checked) removed.add(n);
          else removed.delete(n);
          update();
        };
        const view = document.createElement('button');
        view.textContent = 'Page ' + n + ' · ' + reason;
        view.onclick = () => {
          if (!stage.busy) stage.go(n - 1);
        };
        row.append(pick, view);
        list.append(row);
      }
      reviewed.set(file, removed);
      update();
    } catch (e) {
      status.textContent = errorText(e);
    } finally {
      settings.forEach((i) => (i.disabled = false));
      check.disabled = false;
    }
  };
}
export async function run({ file, report }) {
  const remove = reviewed.get(file);
  requireThat(remove?.size, 'Click Find pages, then select the pages to remove.');
  const src = await openPdf(file),
    doc = await newPdf();
  const keep = src.getPageIndices().filter((i) => !remove.has(i + 1));
  requireThat(keep.length, 'Keep at least one page.');
  report('Copying kept pages…', 0.5);
  for (const p of await doc.copyPages(src, keep)) doc.addPage(p);
  return savePdf(file, 'cleaned', doc, {
    message: remove.size + ' pages removed. Check the result before sharing.',
  });
}
