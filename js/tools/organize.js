import {
  openPdf,
  newPdf,
  savePdf,
  parseRanges,
  $,
  render,
  release,
  withView,
  mobile,
} from '../core.js';
import { field } from '../fields.js';
import { icon } from '../icons.js';
export const fields = [
  field('pages', 'New page order', 'text', '', {
    placeholder: 'All pages',
    hint: 'Use 3, 1, 2, 2 to repeat page 2. Omit a page to remove it.',
  }),
];
export const note = 'Arrange pages with the arrows or type a custom sequence.';
export async function setup({ file, extra, form, signal }) {
  const input = $('[data-key="pages"]', form);
  await withView(file, async (pdf) => {
    if (signal.aborted) return;
    if (pdf.numPages > (mobile ? 40 : 90)) {
      extra.textContent = 'Use the order field for this large document.';
      return;
    }
    let order = parseRanges('', pdf.numPages);
    const images = new Map();
    const draw = () => {
      if (signal.aborted) return;
      extra.innerHTML = order
        .map(
          (idx, k) => `<div class="page-row">
      <img alt="" ${images.has(idx) ? 'src="' + images.get(idx) + '"' : ''}><b>${idx + 1}</b>
      ${['arrow-up', 'arrow-down', 'copy', 'trash-2'].map((key, j) => `<button type="button" class="square" data-k="${k}" data-j="${j}" aria-label="${['Move up', 'Move down', 'Duplicate', 'Remove'][j]} page ${idx + 1}" ${(!j && !k) || (j === 1 && k === order.length - 1) || (j === 3 && order.length === 1) ? 'disabled' : ''}>${icon(key, 15)}</button>`).join('')}</div>`
        )
        .join('');
    };
    extra.className = 'page-rows';
    extra.onclick = (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      const k = +b.dataset.k,
        j = +b.dataset.j;
      if (j <= 1) order.splice(k + (j === 0 ? -1 : 1), 0, order.splice(k, 1)[0]);
      else if (j === 2) order.splice(k, 0, order[k]);
      else order.splice(k, 1);
      input.value = order.map((n) => n + 1).join(', ');
      draw();
    };
    input.onchange = () => {
      try {
        order = parseRanges(input.value, pdf.numPages);
        draw();
      } catch {
        extra.textContent = 'Check the page order.';
      }
    };
    draw();
    for (let n = 0; n < pdf.numPages && !signal.aborted; n++) {
      const p = await pdf.getPage(n + 1);
      const { canvas } = await render(p, 0.17, 15000);
      images.set(n, canvas.toDataURL('image/jpeg', 0.65));
      release(canvas);
      p.cleanup();
    }
    draw();
  });
}
export async function run({ file, options }) {
  const doc = await openPdf(file),
    out = await newPdf();
  const pages = parseRanges(options.pages, doc.getPageCount());
  for (const p of await out.copyPages(doc, pages)) out.addPage(p);
  return savePdf(file, 'organized', out);
}
