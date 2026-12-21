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

// Suggest whole PDF text runs. The user reviews and selects before export.
export function setup({ stage, extra, signal }) {
  extra.innerHTML = `<h3>Find sensitive text</h3><label class="field">Also find exact text<input maxlength="160" placeholder="Name or reference"></label><button id="sweep">Scan pages</button><p class="note">Email, phone and long number patterns. May miss split or scanned text. Each box covers the matching text run. Inspect every page before exporting.</p><small role="status"></small><div class="pro-hits"></div><button id="cover" hidden>Add selected boxes</button>`;
  const scan = extra.querySelector('#sweep'),
    list = extra.querySelector('.pro-hits'),
    msg = extra.querySelector('small'),
    cover = extra.querySelector('#cover');
  let hits = [];
  scan.onclick = async () => {
    scan.disabled = true;
    hits = [];
    cover.hidden = true;
    list.replaceChildren();
    try {
      await stage.ready;
      const pdf = stage.pdf;
      requireThat(pdf, 'Open a readable PDF.');
      const term = extra.querySelector('input').value.trim().toLowerCase();
      const { Util } = await import('../../lib/pdfjs/pdf.min.js');
      for (let index = 0; index < pdf.numPages && hits.length < 500; index++) {
        signal.throwIfAborted();
        msg.textContent = 'Scanning ' + (index + 1) + ' / ' + pdf.numPages;
        const p = await pdf.getPage(index + 1),
          v = p.getViewport({ scale: 1 });
        for (const item of (await p.getTextContent()).items) {
          const s = item.str?.trim();
          if (!s || hits.length >= 500) continue;
          if (
            !(
              /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\d[ ()+.\-]*){8,}/i.test(s) ||
              (term && s.toLowerCase().includes(term))
            )
          )
            continue;
          const [a, b, c, d, x, y] = Util.transform(v.transform, item.transform);
          const h = Math.max(2, Math.hypot(c, d)),
            len = Math.hypot(a, b) || 1;
          const xs = [],
            ys = [];
          for (const u of [0, item.width])
            for (const z of [-0.48, 1.3]) {
              xs.push(x + (a * u) / len + c * z);
              ys.push(y + (b * u) / len + d * z);
            }
          const hit = {
            index,
            mode: 'redact',
            pts: [
              [(Math.min(...xs) - 2) / v.width, (Math.min(...ys) - 2) / v.height],
              [(Math.max(...xs) + 2) / v.width, (Math.max(...ys) + 2) / v.height],
            ],
          };
          const row = document.createElement('div'),
            check = document.createElement('input'),
            jump = document.createElement('button');
          check.type = 'checkbox';
          check.checked = true;
          check.setAttribute('aria-label', 'Include ' + s);
          jump.textContent = 'p. ' + (index + 1) + ' · ' + s.slice(0, 70);
          jump.onclick = () => stage.go(index);
          row.append(check, jump);
          list.append(row);
          hits.push({ hit, check });
        }
        if (index !== stage.index) p.cleanup();
      }
      msg.textContent =
        hits.length + ' suggestions' + (hits.length >= 500 ? ' · limit reached' : '');
      cover.hidden = !hits.length;
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      scan.disabled = false;
    }
  };
  cover.onclick = () => {
    const add = hits.filter((h) => h.check.checked).map((h) => h.hit);
    if (!add.length || stage.busy) return;
    stage.marks.push(...add);
    stage.redo = [];
    stage.refresh();
    stage.go(add[0].index);
    cover.hidden = true;
    list.replaceChildren();
    msg.textContent = add.length + ' boxes added. Review the preview before export.';
  };
}
