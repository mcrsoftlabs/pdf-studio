// Analysis is cached by File identity only for the lifetime of the tab.
import { withView, tick, clamp, requireThat, mobile } from './core.js';

const profiles = new WeakMap();
export function targetBytes(o) {
  const amount =
    o.target === 'custom'
      ? Number(o.custom) * (o.unit === 'mb' ? 1000000 : 1000)
      : Number(o.target ?? 1000) * 1000;
  requireThat(
    Number.isFinite(amount) && amount >= 1000 && amount <= 1e9,
    'Enter a target between 1 KB and 1,000 MB.'
  );
  return Math.round(amount);
}

// A warning heuristic, not signature validation. A signature can cover an earlier revision.
async function signature(file, signal) {
  const decoder = new TextDecoder('latin1');
  let tail = '';
  for (let at = 0; at < file.size; at += 262144) {
    signal?.throwIfAborted();
    const data = tail + decoder.decode(await file.slice(at, at + 262144).arrayBuffer());
    if (/\/ByteRange\s*\[\s*0\s+\d+\s+\d+\s+\d+|\/Type\s*\/(?:Sig|DocTimeStamp)\b/.test(data))
      return true;
    tail = data.slice(-256);
  }
  return false;
}
function sample(n) {
  return [...new Set([1, Math.ceil(n / 2), n])];
}
async function examine(file, signal, preview) {
  const signed = await signature(file, signal);
  const { OPS } = await import('../lib/pdfjs/pdf.min.js');
  const analyze = async (pdf) => {
    let text = 0,
      pictures = 0,
      scans = 0,
      heavy = 0;
    const ids = sample(pdf.numPages);
    for (const id of ids) {
      signal?.throwIfAborted();
      const p = await pdf.getPage(id);
      try {
        const chars = (await p.getTextContent()).items.reduce(
          (n, i) => n + (i.str?.trim().length || 0),
          0
        );
        const ops = await p.getOperatorList();
        let image = 0;
        for (let i = 0; i < ops.fnArray.length; i++) {
          if (
            [
              OPS.paintImageXObject,
              OPS.paintInlineImageXObject,
              OPS.paintImageXObjectRepeat,
              OPS.paintImageMaskXObject,
            ].includes(ops.fnArray[i])
          ) {
            image++;
          }
        }
        if (chars) text++;
        if (image) pictures++;
        if (image >= 3) heavy++;
        if (!chars && image) scans++;
      } finally {
        if (!preview) p.cleanup();
      }
      await tick();
    }
    const type = !pictures
      ? text
        ? 'Text-based'
        : 'Vector or blank'
      : heavy > ids.length / 2
        ? 'Image-heavy'
        : scans === ids.length
          ? 'Likely scan / photo'
          : !text || (pictures === ids.length && text < ids.length)
            ? 'Image-heavy'
            : 'Mixed text & images';
    const advice = !pictures
      ? 'Try Lossless first. Text-only PDFs may have little room to shrink.'
      : text
        ? 'Keep Preserve text clarity on to retain selectable text.'
        : 'Try Scan cleanup. Review faint writing and colored seals before saving.';
    return { signed, type, text, ids, advice, pages: pdf.numPages };
  };
  return preview ? analyze(preview) : withView(file, analyze);
}
export async function inspect(file, signal, preview) {
  let pending = profiles.get(file);
  if (!pending) {
    pending = examine(file, signal, preview);
    profiles.set(file, pending);
    pending.catch(() => profiles.delete(file));
  }
  const info = await pending;
  signal?.throwIfAborted();
  return info;
}
export async function searchStatus(blob, info, signal) {
  try {
    return await withView(blob, async (pdf) => {
      let hits = 0;
      for (const id of info.ids) {
        signal?.throwIfAborted();
        const p = await pdf.getPage(id);
        if ((await p.getTextContent()).items.some((i) => i.str?.trim())) hits++;
        p.cleanup();
      }
      if (!hits) return info.text ? 'No selectable text detected' : 'No text detected';
      return hits + ' / ' + info.ids.length + ' sampled pages have selectable text';
    });
  } catch (e) {
    signal?.throwIfAborted();
    return 'Text check unavailable';
  }
}
export function describe(info) {
  return (
    info.type + ' · ' + info.ids.length + ' of ' + info.pages + ' pages sampled. ' + info.advice
  );
}
export const warning =
  'Possible digital signature. Rewriting the PDF can invalidate it. Keep the signed original.';

// Process strips, retaining only a one-pixel halo and a low-resolution lighting map.
export async function clean(canvas, o, signal) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const tile = clamp(Math.round(w / 27), 18, 96),
    cols = Math.ceil(w / tile),
    rows = Math.ceil(h / tile);
  const map = new Uint8Array(cols * rows);
  const gray = (d, i) => (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
  if (o.shadows) {
    // Estimate local paper white from the 88th percentile, ignoring most strokes.
    for (let r = 0; r < rows; r++) {
      signal?.throwIfAborted();
      const height = Math.min(tile, h - r * tile),
        d = ctx.getImageData(0, r * tile, w, height).data;
      for (let c = 0; c < cols; c++) {
        const hist = new Uint32Array(256);
        let n = 0;
        for (let y = 0; y < height; y += 3)
          for (let x = c * tile; x < Math.min(w, (c + 1) * tile); x += 3) {
            hist[gray(d, (y * w + x) * 4)]++;
            n++;
          }
        let k = 255,
          count = 0;
        while (k > 0 && (count += hist[k]) < n * 0.12) k--;
        map[r * cols + c] = Math.max(120, k);
      }
      if (r % 12 === 0) await tick();
    }
  }
  const white = (x, y) => map[clamp(y, 0, rows - 1) * cols + clamp(x, 0, cols - 1)];
  let previous;
  for (let top = 0; top < h; top += 80) {
    signal?.throwIfAborted();
    const height = Math.min(80, h - top),
      image = ctx.getImageData(0, top, w, height),
      d = image.data;
    const lum = new Uint8Array((height + 2) * w);
    for (let i = 0; i < w * height; i++) lum[i + w] = gray(d, i * 4);
    lum.set(previous || lum.subarray(w, 2 * w));
    previous = lum.slice(height * w, (height + 1) * w);
    if (top + height < h) {
      const next = ctx.getImageData(0, top + height, w, 1).data;
      for (let x = 0; x < w; x++) lum[(height + 1) * w + x] = gray(next, 4 * x);
    } else lum.set(previous, (height + 1) * w);
    for (let y = 0; y < height; y++) {
      const v = (top + y) / tile - 0.5,
        r = Math.floor(v),
        fy = v - r;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4,
          j = (y + 1) * w + x,
          g = lum[j];
        if (o.ink && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 30)
          continue;
        let a = g;
        if (x > 0 && x < w - 1) {
          const mean = (lum[j - 1] + lum[j + 1] + lum[j - w] + lum[j + w]) / 4;
          if (o.noise && Math.abs(g - mean) < 24) a = (g + mean) / 2;
          if (o.sharp) a += 0.52 * (a - mean);
        }
        if (o.shadows) {
          const u = x / tile - 0.5,
            c = Math.floor(u),
            fx = u - c;
          const light =
            (1 - fy) * ((1 - fx) * white(c, r) + fx * white(c + 1, r)) +
            fy * ((1 - fx) * white(c, r + 1) + fx * white(c + 1, r + 1));
          a *= 250 / light;
        }
        if (o.whiten) a = (a - 80) * 1.12 + 80;
        if (o.space && a > 224 && Math.abs(lum[j - w] - g) < 14 && Math.abs(lum[j + w] - g) < 14)
          a = 255;
        if (o.scanTone === 'bw') a = a >= o.cutoff ? 255 : 0;
        if (o.scanTone === 'color') {
          for (let k = 0; k < 3; k++) d[i + k] += a - g;
        } else d[i] = d[i + 1] = d[i + 2] = a;
      }
    }
    ctx.putImageData(image, 0, top);
    if (mobile || top % 240 === 0) await tick();
  }
}
