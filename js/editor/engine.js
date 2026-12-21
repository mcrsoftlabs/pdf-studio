// Isolated document lifetime. The original bytes stay immutable so every undo and
// export can start from the same PDF, including pages with a non-zero crop box.
import { init } from '../../lib/pdfium/index.browser.js';

import { recovery, logicalOrder } from './malayalam.js';

let pdf, memory, source, length, scratch, limits;
function ensure(value, message = 'The PDF could not be processed.') {
  if (!value) throw new Error(message);
  return value;
}
function alloc(size) {
  return ensure(memory.wasmExports.malloc(size), 'Out of memory. Try a smaller PDF.');
}

async function initialize() {
  const res = await fetch(new URL('../../lib/pdfium/pdfium.wasm', import.meta.url));
  ensure(res.ok, 'Open Edit PDF online once to install the offline editor.');
  pdf = await init({ wasmBinary: await res.arrayBuffer() });
  pdf.PDFiumExt_Init();
  memory = pdf.pdfium;
}
// Boot during file selection. Retry a failed speculative fetch on actual open.
const boot = initialize().then(() => true, () => false);
async function open(data, caps) {
  if (!(await boot)) await initialize();
  limits = caps;
  length = data.byteLength;
  source = alloc(length);
  scratch = alloc(352);
  memory.HEAPU8.set(new Uint8Array(data), source);
  return documentJob((doc) => {
    ensure(!pdf.EPDF_IsEncrypted(doc), 'Use Unlock PDF with the document password first.');
    const total = pdf.FPDF_GetPageCount(doc);
    ensure(
      total > 0 && total <= limits.pages,
      'This file is empty or exceeds the page limit for this device.'
    );
    return { total };
  });
}

function documentJob(job) {
  const doc = pdf.FPDF_LoadMemDocument(source, length, '');
  if (!doc)
    throw new Error(
      pdf.FPDF_GetLastError() === 4
        ? 'Use Unlock PDF with the document password first.'
        : 'Cannot open the PDF. Try Repair PDF on a copy.'
    );
  try {
    return job(doc);
  } finally {
    pdf.FPDF_CloseDocument(doc);
  }
}

function pageJob(doc, index, job) {
  const page = ensure(pdf.FPDF_LoadPage(doc, index), 'Unable to load this page.');
  try {
    return job(page);
  } finally {
    pdf.FPDF_ClosePage(page);
  }
}

function geometry(page) {
  const w = pdf.FPDF_GetPageWidthF(page),
    h = pdf.FPDF_GetPageHeightF(page);
  ensure(Number.isFinite(w + h) && w > 0 && h > 0, 'Invalid page size.');
  ensure(pdf.FPDF_GetPageBoundingBox(page, scratch));
  const [left, top, right, bottom] = new Float32Array(memory.HEAPU8.buffer, scratch, 4);
  const rotation = pdf.FPDFPage_GetRotation(page);
  // Displayed page coordinates (origin bottom left) -> PDF user space.
  const matrix = [
    [1, 0, 0, 1, left, bottom],
    [0, 1, -1, 0, right, bottom],
    [-1, 0, 0, -1, right, top],
    [0, -1, 1, 0, left, top],
  ][rotation];
  return { w, h, matrix };
}

function point(geo, x, y) {
  const [a, b, c, d, e, f] = geo.matrix;
  return [a * (x - e) + b * (y - f), geo.h - c * (x - e) - d * (y - f)];
}

const codeAt = (text, i) => {
  const cp = pdf.FPDFText_GetUnicode(text, i);
  return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
};

// Read the original PDF font and baseline before any content is removed.
const decoder = new TextDecoder();
function attributes(text, i, geo, angle) {
  const len = pdf.FPDFText_GetFontInfo(text, i, scratch + 80, 256, scratch + 64);
  const fontName =
    len > 1 && len <= 256
      ? decoder
          .decode(memory.HEAPU8.subarray(scratch + 80, scratch + 80 + len - 1))
          .replace(/^[A-Z]{6}\+/, '')
      : 'Unknown';
  const flags = len && len <= 256 ? new Uint32Array(memory.HEAPU8.buffer, scratch + 64, 1)[0] : 0;
  const bold = pdf.FPDFText_GetFontWeight(text, i) >= 600 || /bold|black|heavy/i.test(fontName);
  const italic = !!(flags & 64) || /italic|oblique/i.test(fontName);
  const face =
    /courier|mono|consolas/i.test(fontName) || flags & 1
      ? 'Courier'
      : /times|cambria|georgia|garamond|baskerville/i.test(fontName) || flags & 2
        ? 'Times'
        : 'Helvetica';
  let color = '#15171f';
  if (pdf.FPDFText_GetFillColor(text, i, scratch, scratch + 4, scratch + 8, scratch + 12)) {
    color =
      '#' +
      Array.from(new Uint32Array(memory.HEAPU8.buffer, scratch, 3), (v) =>
        v.toString(16).padStart(2, '0')
      ).join('');
  }
  let origin = null;
  if (pdf.FPDFText_GetCharOrigin(text, i, scratch, scratch + 8))
    origin = point(geo, ...new Float64Array(memory.HEAPU8.buffer, scratch, 2));
  return { fontName, bold, italic, face, color, angle, origin };
}
// Keep stable character offsets into the ORIGINAL text page, even after edits.
// Tight ink boxes protect neighbouring columns when text is very close together.
function readWords(page, geo) {
  const text = pdf.FPDFText_LoadPage(page);
  const words = [];
  const recover = recovery(pdf, memory, scratch, alloc);
  const visual = new Set();
  const faces = new Map();
  if (!text) return { words };
  try {
    const count = pdf.FPDFText_CountChars(text);
    if (count > 100000) return { words, tooDense: true };
    let previous = null,
      word = null,
      line = 0,
      lastObject = null,
      invisible = false;
    for (let i = 0; i < count; i++) {
      const ch = codeAt(text, i);
      const generated = pdf.FPDFText_IsGenerated(text, i) === 1;
      // Some embedded fonts split a Malayalam cluster across multiple text
      // objects. A synthesized spacer following a vowel mark is not a word break.
      if (
        generated &&
        ch === ' ' &&
        word &&
        /[\u0d3e-\u0d4d]$/.test(word.text) &&
        i + 1 < count &&
        /[\u0d00-\u0d7f]/.test(codeAt(text, i + 1))
      )
        continue;
      if (!ch || /\s/.test(ch) || generated) {
        if (ch === '\n' || ch === '\r') {
          previous = null;
          line++;
        }
        word = null;
        continue;
      }
      // An OCR image may have an invisible copy of its words underneath.
      // Deleting that layer would leave the visible letters in place.
      const object = pdf.FPDFText_GetTextObject(text, i);
      if (object !== lastObject) {
        lastObject = object;
        invisible = object && [3, 7].includes(pdf.FPDFTextObj_GetTextRenderMode(object));
      }
      if (invisible) {
        word = null;
        continue;
      }
      if (!pdf.FPDFText_GetCharBox(text, i, scratch, scratch + 8, scratch + 16, scratch + 24))
        continue;
      const [l, r, b, t] = new Float64Array(memory.HEAPU8.buffer, scratch, 4);
      if (!(l < r && b < t && Number.isFinite(l + r + t + b))) continue;
      let theta = 0;
      let size = pdf.FPDFText_GetFontSize(text, i) || 12;
      if (pdf.FPDFText_GetMatrix(text, i, scratch + 32)) {
        const [a, b, c, d] = new Float32Array(memory.HEAPU8.buffer, scratch + 32, 4);
        theta = Math.atan2(geo.matrix[1], geo.matrix[0]) - Math.atan2(b, a);
        size *= Math.hypot(c, d) || 1;
      }
      const [x0, y0] = point(geo, l, t),
        [x1, y1] = point(geo, r, b);
      const x = Math.min(x0, x1),
        y = Math.min(y0, y1),
        w = Math.abs(x1 - x0),
        h = Math.abs(y1 - y0);
      if (x + w < 0 || y + h < 0 || x > geo.w || y > geo.h) {
        word = null;
        continue;
      }
      const gap = previous
        ? Math.max(
            0,
            x - (previous.x + previous.w),
            previous.x - (x + w),
            y - (previous.y + previous.h),
            previous.y - (y + h)
          )
        : 0;
      const joinVowel = word && /[\u0d3e-\u0d4d]$/.test(word.text) && /[\u0d00-\u0d7f]/.test(ch);
      if (gap > size * (joinVowel ? 1.4 : 0.23)) word = null;
      if (gap > size * 2) {
        line++;
        word = null;
      }
      if (!word) {
        word = {
          id: i,
          text: '', raw: '',
          line,
          size,
          x,
          y,
          w,
          h,
          l,
          t,
          r,
          b,
          ...attributes(text, i, geo, ((Math.round((theta * 2) / Math.PI) % 4) + 4) % 4),
        };
        words.push(word);
      }
      let replacement = '';
      if (/^(Meera|Manjari)/i.test(word.fontName) && object) {
        if (!faces.has(word)) faces.set(word, pdf.FPDFTextObj_GetFont(object));
      }
      if (faces.has(word) && pdf.FPDFText_HasUnicodeMapError(text,i) === 1) {
        replacement = recover(object, ch.codePointAt(0));
        if (replacement) visual.add(faces.get(word));
      }
      word.raw += ch;
      word.text += replacement || ch;
      word.l = Math.min(l, word.l);
      word.t = Math.max(t, word.t);
      word.r = Math.max(r, word.r);
      word.b = Math.min(b, word.b);
      const right = Math.max(x + w, word.x + word.w),
        bottom = Math.max(y + h, word.y + word.h);
      word.x = Math.min(x, word.x);
      word.y = Math.min(y, word.y);
      word.w = right - word.x;
      word.h = bottom - word.y;
      previous = { x, y, w, h };
    }
    for (const item of words) {
      if (visual.has(faces.get(item))) item.text = logicalOrder(item.text);
    }
    return { words };
  } finally {
    pdf.FPDFText_ClosePage(text);
  }
}

const removalError =
  'The selected text overlaps other content or is inside a grouped PDF object. Try a smaller selection. This edit was not applied.';
function removeWords(page, words, ids, geo) {
  if (!ids.length) return;
  const chosen = new Set(ids);
  const remove = words.filter((w) => chosen.has(w.id));
  ensure(remove.length === chosen.size, removalError);
  // Remove the selected text operators, with no cover rectangle. A shaped
  // Malayalam cluster may have a wider advance than its reported ink bounds.
  for (const { l, t, r, b, text, size } of remove) {
    let right = r;
    if (/[\u0d00-\u0d7f]/.test(text)) {
      right += size * 0.4;
      for (const other of words) {
        if (other.l > r && other.t > b && other.b < t)
          right = Math.min(right, Math.max(r, other.l - 0.4));
      }
    }
    new Float32Array(memory.HEAPU8.buffer, scratch, 4).set([l, t, right, b]);
    ensure(pdf.EPDFText_RedactInRect(page, scratch, false, false), removalError);
  }
  ensure(pdf.FPDFPage_GenerateContent(page), removalError);
  // Refuse an edit if the removed characters differ from the intended selection.
  const remaining = words
    .filter((w) => !chosen.has(w.id))
    .map((w) => w.raw)
    .join('');
  const after = readWords(page, geo)
    .words.map((w) => w.raw)
    .join('');
  // PDFium can reorder runs in rotated pages. Count the actual glyphs there.
  ensure(
    after === remaining || [...after].sort().join('') === [...remaining].sort().join(''),
    removalError
  );
}

// IDs are page object positions in the immutable source, never resource names.
// Reusing the same XObject elsewhere must not remove its other placements.
function pictures(page, geo) {
  const result = [];
  const count = pdf.FPDFPage_CountObjects(page);
  for (let id = 0; id < count; id++) {
    const obj = pdf.FPDFPage_GetObject(page, id);
    if (
      !obj ||
      pdf.FPDFPageObj_GetType(obj) !== 3 ||
      !pdf.FPDFPageObj_GetBounds(obj, scratch, scratch + 4, scratch + 8, scratch + 12)
    )
      continue;
    const [l, b, r, t] = new Float32Array(memory.HEAPU8.buffer, scratch, 4);
    const [x0, y0] = point(geo, l, t),
      [x1, y1] = point(geo, r, b);
    const x = Math.max(0, Math.min(x0, x1)),
      y = Math.max(0, Math.min(y0, y1));
    const w = Math.min(geo.w, Math.max(x0, x1)) - x,
      h = Math.min(geo.h, Math.max(y0, y1)) - y;
    if (w > 0 && h > 0) result.push({ id, x, y, w, h });
  }
  return result;
}
function removeImages(page, ids = []) {
  if (!ids.length) return;
  const error = 'Cannot remove this image safely. The original is unchanged.';
  for (const i of [...new Set(ids)].sort((a, b) => b - a)) {
    const obj = pdf.FPDFPage_GetObject(page, i);
    ensure(
      obj && pdf.FPDFPageObj_GetType(obj) === 3 && pdf.FPDFPage_RemoveObject(page, obj),
      error
    );
    pdf.FPDFPageObj_Destroy(obj);
  }
  ensure(pdf.FPDFPage_GenerateContent(page), error);
}
// Isolate one placement on a temporary page, including its mask, clip and rotation.
// Never sample neighboring text or annotations from the composed preview.
function extractImage({ index, objectId, budget }) {
  return documentJob((doc) =>
    pageJob(doc, index, (page) => {
      const geo = geometry(page);
      const o = ensure(
        pictures(page, geo).find((x) => x.id === objectId),
        'Image no longer available.'
      );
      const count = pdf.FPDFPage_CountObjects(page);
      for (let i = 0; i < count; i++)
        if (i !== objectId)
          ensure(
            pdf.FPDFPageObj_SetIsActive(pdf.FPDFPage_GetObject(page, i), false),
            'Cannot isolate this image.'
          );
      const obj = pdf.FPDFPage_GetObject(page, objectId);
      let scale = 3;
      if (pdf.FPDFImageObj_GetImagePixelSize(obj, scratch, scratch + 4)) {
        const [w, h] = new Uint32Array(memory.HEAPU8.buffer, scratch, 2);
        scale = Math.max(1, Math.max(w, h) / Math.max(o.w, o.h));
      }
      ensure(budget > 10000, 'Image memory limit. Save and reopen a copy first.');
      scale = Math.min(
        scale,
        limits.side / Math.max(o.w, o.h),
        Math.sqrt(Math.min(budget, limits.pixels) / (o.w * o.h)),
        1e7 / Math.max(geo.w, geo.h)
      );
      const width = Math.max(1, Math.round(o.w * scale)),
        height = Math.max(1, Math.round(o.h * scale));
      const bmp = ensure(pdf.FPDFBitmap_Create(width, height, 1));
      try {
        pdf.FPDFBitmap_FillRect(bmp, 0, 0, width, height, 0);
        pdf.FPDF_RenderPageBitmap(
          bmp,
          page,
          -Math.round(o.x * scale),
          -Math.round(o.y * scale),
          Math.round(geo.w * scale),
          Math.round(geo.h * scale),
          0,
          16
        );
        const ptr = pdf.FPDFBitmap_GetBuffer(bmp);
        const pixels = memory.HEAPU8.slice(ptr, ptr + 4 * width * height);
        let visible = false;
        for (let i = 3; i < pixels.length; i += 4)
          if (pixels[i]) {
            visible = true;
            break;
          }
        ensure(visible, 'This image has no visible pixels.');
        return { width, height, pixels: pixels.buffer };
      } finally {
        pdf.FPDFBitmap_Destroy(bmp);
      }
    })
  );
}
function render({ index, deleted, removedImages = [], scale }) {
  return documentJob((doc) =>
    pageJob(doc, index, (page) => {
      const geo = geometry(page);
      const { words, tooDense } = readWords(page, geo);
      const images = pictures(page, geo).filter((o) => !removedImages.includes(o.id));
      removeImages(page, removedImages);
      removeWords(page, words, deleted, geo);
      const zoom = Math.min(
        scale,
        limits.side / Math.max(geo.w, geo.h),
        Math.sqrt(limits.pixels / (geo.w * geo.h))
      );
      const width = Math.max(1, Math.floor(geo.w * zoom)),
        height = Math.max(1, Math.floor(geo.h * zoom));
      const bitmap = ensure(
        pdf.FPDFBitmap_Create(width, height, 0),
        'Cannot allocate a preview. Reduce the zoom.'
      );
      try {
        pdf.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
        // FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER to obtain browser RGBA pixels.
        pdf.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 17);
        const p = pdf.FPDFBitmap_GetBuffer(bitmap);
        const pixels = memory.HEAPU8.slice(p, p + 4 * width * height).buffer;
        return {
          geo,
          width,
          height,
          pixels,
          tooDense,
          images,
          words: words.map(({ l, t, r, b, raw, ...word }) => word),
        };
      } finally {
        pdf.FPDFBitmap_Destroy(bitmap);
      }
    })
  );
}

// Inspect a single page without allocating a bitmap. Validate replacements
// against a temporary page so a failed batch never leaves partial edits.
function inspect({ index, deleted, validate }) {
  return documentJob((doc) =>
    pageJob(doc, index, (page) => {
      const geo = geometry(page),
        { words, tooDense } = readWords(page, geo);
      if (validate) {
        removeWords(page, words, deleted, geo);
        return {};
      }
      return { geo, tooDense, words: words.map(({ l, t, r, b, raw, ...word }) => word) };
    })
  );
}
function save(changes) {
  return documentJob((doc) => {
    for (const { index, deleted, removedImages } of changes) {
      pageJob(doc, index, (page) => {
        const geo = geometry(page);
        const { words } = readWords(page, geo);
        removeImages(page, removedImages);
        removeWords(page, words, deleted, geo);
      });
    }
    const writer = ensure(pdf.PDFiumExt_OpenFileWriter());
    try {
      // Non-incremental save, so an older revision is not appended to the new copy.
      ensure(pdf.FPDF_SaveAsCopy(doc, writer, 2), 'Could not write the edited PDF.');
      const size = ensure(pdf.PDFiumExt_GetFileWriterSize(writer)),
        ptr = alloc(size);
      try {
        ensure(pdf.PDFiumExt_GetFileWriterData(writer, ptr, size));
        return { file: memory.HEAPU8.slice(ptr, ptr + size).buffer };
      } finally {
        memory.wasmExports.free(ptr);
      }
    } finally {
      pdf.PDFiumExt_CloseFileWriter(writer);
    }
  });
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    const result =
      type === 'open'
        ? await open(data.file, data.limits)
        : type === 'pictures'
          ? documentJob((doc) =>
              pageJob(doc, data.index, (page) => ({ images: pictures(page, geometry(page)) }))
            )
          : type === 'extractImage'
            ? extractImage(data)
            : type === 'render'
              ? render(data)
              : type === 'inspect'
                ? inspect(data)
                : save(data.changes);
    const transfer = result.file || result.pixels;
    self.postMessage({ id, result }, transfer ? [transfer] : []);
  } catch (err) {
    self.postMessage({ id, error: err.message || 'Editing failed on this page.' });
  }
};
