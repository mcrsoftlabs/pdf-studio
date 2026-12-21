import {
  clamp,
  canvasFor,
  toBlob,
  release,
  openPdf,
  savePdf,
  pdfResult,
  rgbOf,
  tick,
} from '../core.js';

import { fontString as font, standard, isBundled, malayalam } from './fonts.js';
// All object positions use points on the displayed (cropped, rotated) page.
// Standard and bundled fonts use PDF text. Device-only fonts use the browser preview as an image.
const measure = document.createElement('canvas').getContext('2d');
export const isLine = (o) => o.kind === 'line' || o.kind === 'arrow';
export const bounds = (p, q) => ({
  x: Math.min(p.x, q.x),
  y: Math.min(p.y, q.y),
  w: Math.abs(p.x - q.x),
  h: Math.abs(p.y - q.y),
});
export const inside = (o, p, gap = 0) =>
  p.x >= o.x - gap && p.x <= o.x + o.w + gap && p.y >= o.y - gap && p.y <= o.y + o.h + gap;
export const intersects = (o, box) =>
  o.x + o.w >= box.x && o.y + o.h >= box.y && o.x <= box.x + box.w && o.y <= box.y + box.h;
export function placed(o, geo) {
  const factor = Math.min(1, geo.w / Math.max(0.01, o.w), geo.h / Math.max(0.01, o.h));
  const w = o.w * factor,
    h = o.h * factor;
  return { ...o, x: clamp(o.x, 0, geo.w - w), y: clamp(o.y, 0, geo.h - h), w, h };
}

export function label(o, geo) {
  measure.font = font(o);
  const lines = [];
  for (const raw of o.text.split('\n')) {
    if (!o.wrap || !o.wrapWidth || measure.measureText(raw).width <= o.wrapWidth) {
      lines.push(raw);
      continue;
    }
    let current = '';
    for (const word of raw.split(/(\s+)/)) {
      if (current.trim() && measure.measureText(current + word).width > o.wrapWidth) {
        lines.push(current.trimEnd());
        current = '';
      }
      if (current || word.trim()) current += word;
    }
    if (current) lines.push(current);
  }
  const tw = Math.max(
    1,
    o.wrap && o.align && o.align !== 'left' ? o.wrapWidth || 0 : 0,
    ...lines.map((line) => measure.measureText(line).width)
  );
  const spacing = o.size * (o.leading || 1.35),
    th = spacing * lines.length;
  const swap = o.angle % 2 === 1;
  return placed({ ...o, lines, tw, th, w: swap ? th : tw, h: swap ? tw : th, spacing }, geo);
}

export function shape(kind, p, q, options) {
  const rect = bounds(p, q);
  return { ...options, ...rect, kind, flipX: p.x > q.x, flipY: p.y > q.y };
}

export function resize(o, handle, p, geo, min) {
  let x = o.x,
    y = o.y,
    r = o.x + o.w,
    b = o.y + o.h;
  if (handle.includes('w')) x = clamp(p.x, 0, r - Math.min(min, o.w));
  if (handle.includes('n')) y = clamp(p.y, 0, b - Math.min(min, o.h));
  if (handle.includes('e')) r = clamp(p.x, x + Math.min(min, o.w), geo.w);
  if (handle.includes('s')) b = clamp(p.y, y + Math.min(min, o.h), geo.h);
  return { ...o, x, y, w: r - x, h: b - y };
}

function segments(o) {
  const a = { x: o.x + (o.flipX ? o.w : 0), y: o.y + (o.flipY ? o.h : 0) };
  const b = { x: o.x + (o.flipX ? 0 : o.w), y: o.y + (o.flipY ? 0 : o.h) };
  const lines = [[a, b]];
  if (o.kind === 'arrow') {
    const angle = Math.atan2(b.y - a.y, b.x - a.x),
      length = Math.min(Math.hypot(o.w, o.h) * 0.47, 7 + 2 * o.weight);
    for (const dir of [-0.48, 0.48])
      lines.push([
        b,
        { x: b.x - length * Math.cos(angle + dir), y: b.y - length * Math.sin(angle + dir) },
      ]);
  }
  return lines;
}

export function hit(o, p, tolerance) {
  if (o.hidden) return false;
  if (o.spin) {
    const angle = (-o.spin * Math.PI) / 180,
      x = o.x + o.w / 2,
      y = o.y + o.h / 2,
      u = p.x - x,
      v = p.y - y;
    p = {
      x: x + u * Math.cos(angle) - v * Math.sin(angle),
      y: y + u * Math.sin(angle) + v * Math.cos(angle),
    };
  }
  if (!inside(o, p, tolerance)) return false;
  if (!isLine(o)) return true;
  const [[a, b]] = segments(o);
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= tolerance + o.weight / 2;
}

function paintLabel(ctx, o) {
  ctx.font = font(o);
  ctx.fillStyle = o.color;
  (o.lines || o.text.split('\n')).forEach((s, i) => {
    const w = ctx.measureText(s).width,
      x = shift(o, o.tw - w),
      y = o.size + i * o.spacing;
    ctx.fillText(s, x, y);
    if (o.underline) ctx.fillRect(x, y + o.size * 0.12, w, o.size * 0.055);
  });
}
const shift = (o, delta) => delta * (o.align === 'center' ? 0.5 : o.align === 'right' ? 1 : 0);
export function paint(ctx, o) {
  const { kind, x, y, w, h, color, weight } = o;
  if (o.hidden) return;
  ctx.save();
  if (o.spin) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate((o.spin * Math.PI) / 180);
    ctx.translate(-x - w / 2, -y - h / 2);
  }
  ctx.lineWidth = weight;
  ctx.strokeStyle = ctx.fillStyle = color;
  if (kind === 'image') ctx.drawImage(o.asset.canvas, x, y, w, h);
  else if (kind === 'text') {
    const a = o.angle || 0;
    ctx.translate(x + ([1, 2].includes(a) ? w : 0), y + ([2, 3].includes(a) ? h : 0));
    ctx.rotate((a * Math.PI) / 2);
    ctx.scale((a % 2 ? h : w) / o.tw, (a % 2 ? w : h) / o.th);
    if (!o.transparent) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, o.tw, o.th);
    }
    paintLabel(ctx, o);
  } else if (kind === 'whiteout' || kind === 'highlight') {
    if (kind === 'whiteout') ctx.fillStyle = '#fff';
    else ctx.globalAlpha = 0.34;
    ctx.fillRect(x, y, w, h);
  } else if (isLine(o)) {
    ctx.beginPath();
    for (const [a, b] of segments(o)) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  } else {
    ctx.beginPath();
    if (kind === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
    else ctx.rect(x, y, w, h);
    if (!o.transparent) ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

async function drawText(doc, page, o, y, color, fonts) {
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, StandardFonts } = PDFLib;
  let face;
  if (standard(o.face)) {
    const family =
      (o.face === 'Times' ? 'TimesRoman' : o.face) +
      (o.bold ? 'Bold' : '') +
      (o.italic ? (o.face === 'Times' ? 'Italic' : 'Oblique') : '');
    if (!fonts.has(family)) fonts.set(family, await doc.embedFont(StandardFonts[family]));
    face = fonts.get(family);
  }
  if (!o.transparent)
    page.drawRectangle({ x: o.x, y, width: o.w, height: o.h, color: rgbOf('#ffffff') });
  let latin = !!face;
  if (face)
    try {
      face.encodeText(o.text.replace(/\n/g, ''));
    } catch {
      latin = false;
    }
  const lines = o.lines || o.text.split('\n');
  if (latin) {
    const width = Math.max(
      0.01,
      o.align && o.align !== 'left' ? o.tw : 0,
      ...lines.map((line) => face.widthOfTextAtSize(line, o.size))
    );
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(o.w / width, 0, 0, o.h / o.th, o.x, y)
    );
    lines.forEach((line, i) => {
      const w = face.widthOfTextAtSize(line, o.size),
        x = shift(o, width - w);
      if (o.underline)
        page.drawRectangle({
          x,
          y: o.th - o.size * 1.175 - i * o.spacing,
          width: w,
          height: o.size * 0.055,
          color,
        });
      if (line)
        page.drawText(line, {
          x,
          y: o.th - o.size - i * o.spacing,
          size: o.size,
          font: face,
          color,
        });
    });
    page.pushOperators(popGraphicsState());
  } else {
    if (isBundled(o.face) || (standard(o.face) && malayalam(o.text))) {
      const { encodeLines } = await import('./embedding.js');
      const rows = await encodeLines(doc, fonts, o, lines);
      if (!rows)
        throw Error(
          'Unsupported character. Remove unusual symbols or choose a local font for visual export.'
        );
      const {
        beginText,
        endText,
        setFontAndSize,
        setTextMatrix,
        setFillingColor,
        showText,
        PDFHexString,
      } = PDFLib;
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(o.w / o.tw, 0, 0, o.h / o.th, o.x, y),
        setFillingColor(color)
      );
      rows.forEach((runs, i) => {
        const width = runs.reduce((n, r) => n + r.width, 0);
        if (!width) return;
        measure.font = font(o);
        const w = measure.measureText(lines[i]).width,
          x = shift(o, o.tw - w),
          baseline = o.th - o.size - i * o.spacing;
        if (o.underline)
          page.drawRectangle({
            x,
            y: baseline - o.size * 0.175,
            width: w,
            height: o.size * 0.055,
            color,
          });
        page.pushOperators(
          beginText(),
          setTextMatrix(w / width, 0, o.italic ? 0.2 : 0, 1, x, baseline)
        );
        const stroke = o.bold && runs.some((r) => !r.font.name.endsWith('-700'));
        page.pushOperators(PDFLib.setTextRenderingMode(0));
        if (stroke)
          page.pushOperators(
            PDFLib.setStrokingColor(color),
            PDFLib.setLineWidth(o.size * 0.025),
            PDFLib.setTextRenderingMode(2)
          );
        for (const r of runs) {
          if (!r.font.keys) r.font.keys = new WeakMap();
          if (!r.font.keys.has(page))
            r.font.keys.set(page, page.node.newFontDictionary('Studio', r.font.ref));
          page.pushOperators(
            setFontAndSize(r.font.keys.get(page), o.size),
            showText(PDFHexString.of(r.codes))
          );
        }
        page.pushOperators(endText());
      });
      page.pushOperators(popGraphicsState());
      return;
    }
    // Unlicensed device font bytes never enter the PDF.
    const pad = o.size * 0.6,
      w = o.tw + pad * 2,
      h = o.th + pad * 2;
    const canvas = canvasFor(w, h, Math.max(4, (4 * o.w) / o.tw, (4 * o.h) / o.th));
    try {
      const ctx = canvas.getContext('2d');
      ctx.scale(canvas.width / w, canvas.height / h);
      ctx.translate(pad, pad);
      paintLabel(ctx, o);
      const image = await doc.embedPng(await (await toBlob(canvas)).arrayBuffer());
      page.drawImage(image, {
        x: o.x - (pad * o.w) / o.tw,
        y: y - (pad * o.h) / o.th,
        width: (o.w * w) / o.tw,
        height: (o.h * h) / o.th,
      });
    } finally {
      release(canvas);
    }
  }
}

async function drawObject(doc, page, geo, o, fonts) {
  const { x, w, h, kind } = o,
    y = geo.h - o.y - h,
    color = rgbOf(o.color);
  if (kind === 'image') {
    if (!fonts.has(o.asset))
      fonts.set(o.asset, await doc.embedPng(await (await toBlob(o.asset.canvas)).arrayBuffer()));
    page.drawImage(fonts.get(o.asset), { x, y, width: w, height: h });
    return;
  }
  if (kind === 'text' && o.angle) {
    const matrix = [
      null,
      [0, -1, 1, 0, x, y + h],
      [-1, 0, 0, -1, x + w, y + h],
      [0, 1, -1, 0, x + w, y],
    ][o.angle];
    page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(...matrix));
    await drawText(
      doc,
      page,
      { ...o, x: 0, w: o.angle % 2 ? h : w, h: o.angle % 2 ? w : h },
      0,
      color,
      fonts
    );
    page.pushOperators(PDFLib.popGraphicsState());
    return;
  }
  if (kind === 'text') return drawText(doc, page, o, y, color, fonts);
  if (kind === 'whiteout' || kind === 'highlight') {
    const white = kind === 'whiteout';
    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      color: white ? rgbOf('#ffffff') : color,
      opacity: white ? 1 : 0.34,
    });
  } else if (isLine(o)) {
    for (const [a, b] of segments(o)) {
      page.drawLine({
        start: { x: a.x, y: geo.h - a.y },
        end: { x: b.x, y: geo.h - b.y },
        color,
        thickness: o.weight,
      });
    }
  } else {
    const style = {
      borderColor: color,
      borderWidth: o.weight,
      ...(o.transparent ? {} : { color }),
    };
    if (kind === 'ellipse')
      page.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: w / 2, yScale: h / 2, ...style });
    else page.drawRectangle({ x, y, width: w, height: h, ...style });
  }
}

export async function exportPdf(file, pages, request, signal) {
  const edits = [...pages].map(([index, page]) => ({ index, ...page }));
  const changes = edits
    .filter((p) => p.deleted.length || p.removedImages?.length)
    .map(({ index, deleted, removedImages }) => ({ index, deleted, removedImages }));
  const source = changes.length ? (await request('save', { changes })).file : file;
  const layers = edits.filter((p) => p.objects.length);
  if (!layers.length) return pdfResult(file, 'edited', source);
  const doc = await openPdf(source instanceof ArrayBuffer ? new Blob([source]) : source);
  const fonts = new Map();
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix } = PDFLib;
  for (const { index, objects, geo } of layers) {
    signal.throwIfAborted();
    const page = doc.getPage(index);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...geo.matrix));
    for (const o of objects) {
      if (o.hidden) continue;
      if (o.spin) {
        const a = (-o.spin * Math.PI) / 180,
          c = Math.cos(a),
          s = Math.sin(a),
          x = o.x + o.w / 2,
          y = geo.h - o.y - o.h / 2;
        page.pushOperators(
          pushGraphicsState(),
          concatTransformationMatrix(c, s, -s, c, x - c * x + s * y, y - s * x - c * y)
        );
      }
      await drawObject(doc, page, geo, o, fonts);
      if (o.spin) page.pushOperators(popGraphicsState());
    }
    page.pushOperators(popGraphicsState());
    await tick();
  }
  if ([...fonts.keys()].some((k) => typeof k === 'string' && k.startsWith('unicode:')))
    (await import('./embedding.js')).finishFonts(doc, fonts);
  return savePdf(file, 'edited', doc);
}
