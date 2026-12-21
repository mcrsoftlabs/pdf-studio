import {
  lib,
  url,
  eachPage,
  textResult,
  savePdf,
  addPicture,
  newPdf,
  requireThat,
  LIMIT,
} from '../core.js';
import { pages, choose, field } from '../fields.js';
export const fields = [
  choose(
    'lang',
    'Recognition language',
    {
      eng: 'English',
      mal: 'Malayalam',
      'eng+mal': 'English + Malayalam',
    },
    'eng+mal'
  ),
  field('review', 'Review and correct each page', 'checkbox', false),
  choose('output', 'Output', { pdf: 'Searchable PDF', txt: 'Plain text' }),
  choose('dpi', 'Resolution', { 144: '144 dpi', 200: '200 dpi', 260: '260 dpi' }, '200'),
  pages,
];
export const note =
  'Uses local Tesseract language data. Outputs only selected pages. Searchable copies combine page images and an invisible text layer. Check recognition before relying on it.';
async function getFont(doc, path) {
  const res = await fetch(url(path));
  requireThat(res.ok, 'OCR font unavailable. Prepare offline files first.');
  return doc.embedFont(await res.arrayBuffer(), { subset: true });
}
export async function run(job) {
  const o = job.options;
  job.report('Starting the local OCR engine…', 0.02);
  const T = await lib('tesseract/tesseract.min.js', 'Tesseract');
  const path = url('lib/tesseract/');
  const searchable = o.output !== 'txt',
    text = [];
  let worker,
    doc,
    latin,
    mal,
    used = 0,
    progress = 0,
    count = 1;
  if (searchable) {
    doc = await newPdf();
    doc.registerFontkit(await lib('fontkit.umd.min.js', 'fontkit'));
    latin = await getFont(doc, 'lib/pdfjs/standard_fonts/LiberationSans-Regular.ttf');
    if (o.lang.includes('mal')) mal = await getFont(doc, 'fonts/NotoSansMalayalam-Regular.ttf');
  }
  const stop = () => worker?.terminate();
  try {
    job.signal.throwIfAborted();
    worker = await T.createWorker(o.lang, T.OEM.LSTM_ONLY, {
      workerPath: path + 'worker.min.js',
      workerBlobURL: false,
      langPath: path,
      corePath: path,
      cacheMethod: 'none',
      gzip: true,
      logger: (m) => {
        if (m.status === 'recognizing text' && !job.signal.aborted)
          job.report(
            'Recognizing page ' + (progress + 1) + ' of ' + count,
            (progress + m.progress) / count
          );
      },
      errorHandler: () => {},
    });
    job.signal.addEventListener('abort', stop, { once: true });
    await eachPage(
      job,
      async ({ canvas, view, i, total }) => {
        progress = i;
        count = total;
        const { data } = await worker.recognize(
          canvas,
          {},
          { text: true, blocks: searchable || o.review }
        );
        const lines = (data.blocks || [])
          .flatMap((b) => b.paragraphs || [])
          .flatMap((p) => p.lines || []);
        if (o.review && lines.length) {
          await correct(canvas, lines, i, job.signal);
          text.push(lines.map((l) => l.words.map((w) => w.text.trim()).join(' ')).join('\n'));
        } else text.push(data.text.trim());
        if (!searchable) return;
        const { page, length } = await addPicture(doc, canvas, view.width, view.height, 0.93);
        requireThat((used += length) < LIMIT.bytes, 'Process fewer pages per batch.');
        const sx = view.width / canvas.width,
          sy = view.height / canvas.height;
        const P = PDFLib,
          resources = new Map();
        const key = (font) => {
          if (!resources.has(font))
            resources.set(font, page.node.newFontDictionary(font.name, font.ref));
          return resources.get(font);
        };
        // Render mode 3 is invisible. Keep the original Unicode order for searching
        // even when a visible Indic font would move vowel signs ahead of consonants.
        for (const block of data.blocks || [])
          for (const para of block.paragraphs || [])
            for (const line of para.lines || []) {
              page.pushOperators(P.pushGraphicsState(), P.beginText(), P.setTextRenderingMode(3));
              for (const word of line.words || []) {
                const t = word.text?.trim();
                if (!t) continue;
                const { x0, x1, y1 } = word.bbox;
                const font = mal && /[\u0d00-\u0d7f]/.test(t) ? mal : latin;
                let codes = '',
                  width = 0;
                const placeholder = font === mal ? font.encodeText('◌').asString() : null;
                for (const char of t) {
                  width += font.widthOfTextAtSize(char, 1);
                  const glyphs = font.encodeText(char).asString().match(/.{4}/g) || [];
                  for (const glyph of glyphs) {
                    // Ignore the dotted circle added when fontkit shapes an isolated vowel sign.
                    if (glyph === placeholder && char !== '◌')
                      width -= font.widthOfTextAtSize('◌', 1);
                    else codes += glyph;
                  }
                }
                if (font === mal && word !== line.words.at(-1))
                  codes += font.encodeText(' ').asString();
                const height = Math.max(1, (line.bbox.y1 - line.bbox.y0) * sy);
                const scaleX = ((x1 - x0) * sx) / Math.max(0.01, width * height);
                page.pushOperators(
                  P.setFontAndSize(key(font), height),
                  P.setTextMatrix(
                    scaleX,
                    0,
                    0,
                    1,
                    x0 * sx,
                    view.height - (line.bbox.y1 || y1) * sy
                  ),
                  P.showText(P.PDFHexString.of(codes))
                );
              }
              page.pushOperators(P.endText(), P.popGraphicsState());
            }
      },
      { scale: +o.dpi / 72 }
    );
    const full = text.join('\n\n');
    requireThat(
      full.trim(),
      'No legible text found. Check the language or try a higher resolution.'
    );
    return searchable
      ? savePdf(job.file, 'searchable', doc, { text: full })
      : textResult(job.file, 'ocr', full);
  } finally {
    job.signal.removeEventListener('abort', stop);
    await stop();
  }
}

function correct(canvas, lines, i, signal) {
  return new Promise((resolve, reject) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'pro-ocr';
    dlg.innerHTML =
      '<h2>Review OCR · ' +
      (i + 1) +
      '</h2><p>Correct the text for each line. The visible scan stays unchanged.</p><section></section><div class="row"><button>Cancel</button><button class="primary">Apply corrections</button></div>';
    signal.throwIfAborted();
    const section = dlg.querySelector('section');
    const budget = Math.floor(3000000 / Math.max(1, lines.length));

    for (const line of lines) {
      const { x0, y0, x1, y1 } = line.bbox,
        c = document.createElement('canvas');
      c.width = Math.max(
        1,
        Math.min(850, x1 - x0, Math.floor(Math.sqrt((budget * (x1 - x0)) / Math.max(1, y1 - y0))))
      );
      c.height = Math.max(
        1,
        Math.min(100, Math.round(((y1 - y0) * c.width) / Math.max(1, x1 - x0)))
      );
      c.getContext('2d').drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
      const input = document.createElement('input');
      input.value = line.words.map((w) => w.text.trim()).join(' ');
      input.defaultValue = input.value;
      section.append(c, input);
    }
    document.body.append(dlg);
    const cancel = () => {
      signal.removeEventListener('abort', cancel);
      dlg.remove();
      reject(new DOMException('Review cancelled', 'AbortError'));
    };
    signal.addEventListener('abort', cancel, { once: true });
    dlg.oncancel = cancel;
    dlg.querySelector('button').onclick = cancel;
    dlg.querySelector('.primary').onclick = () => {
      [...section.querySelectorAll('input')].forEach((el, j) => {
        if (el.value !== el.defaultValue) {
          const b = lines[j].bbox,
            s = el.value.trim(),
            scale = (b.x1 - b.x0) / Math.max(1, s.length);
          lines[j].words = Array.from(s.matchAll(/\S+/gu), (m) => ({
            text: m[0],
            bbox: { ...b, x0: b.x0 + m.index * scale, x1: b.x0 + (m.index + m[0].length) * scale },
          }));
        }
      });
      signal.removeEventListener('abort', cancel);
      dlg.remove();
      resolve();
    };
    dlg.showModal();
  });
}
