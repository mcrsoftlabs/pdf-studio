import { canvasFor, clamp, mobile, requireThat } from '../core.js';
import { label, placed } from './objects.js?editor=8.0';
import { detectedFace } from './fonts.js';

// Text coordinates in PDFium are baseline origins. Map our upright text box
// back to the visible page, including quarter turns and cropped page offsets.
export function styleOf(first) {
  const { bold, italic, color, angle } = first;
  const face = detectedFace(first);
  return {
    face,
    bold,
    italic,
    color,
    angle,
    size: clamp(Math.round(first.size * 100) / 100, 4, 240),
    transparent: true,
  };
}
export const fontInfo = (w) => w.fontName + ' · ' + Number(w.size.toFixed(2)) + ' pt';
export const readSelection = (words) =>
  words.map((w, i) => (!i ? '' : words[i - 1].line === w.line ? ' ' : '\n') + w.text).join('');
export function replaceLabel(words, text, geo, style = styleOf(words[0]), fit = true) {
  const first = words[0],
    a = first.angle,
    swap = a % 2;
  const o = label({ ...style, angle: a, text, kind: 'text', x: 0, y: 0 }, geo);
  if (fit && words.every((w) => w.line === first.line) && !text.includes('\n')) {
    const k = swap ? 'y' : 'x',
      d = swap ? 'h' : 'w';
    const span = Math.max(...words.map((w) => w[k] + w[d])) - Math.min(...words.map((w) => w[k]));
    o[d] = Math.min(o[d], span + first.size * 0.09);
  }
  const [u, v] = first.origin || [first.x, first.y + first.size * 0.8];
  const s = style.size;
  return placed(
    { ...o, x: [u, u + s - o.w, u - o.w, u - s][a], y: [v - s, v, v + s - o.h, v - o.h][a] },
    geo
  );
}

// Use literal matches. Retain prefix and suffix when a match occupies only
// part of a PDF word, and never merge occurrences on separate lines.
export function findOnPage(model, words, query, caseSensitive, whole) {
  const results = [];
  const literal = query.normalize().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(literal, caseSensitive ? 'gu' : 'giu');
  function find(text, spans, object) {
    const normalized = text.normalize();
    let indices;
    if (normalized !== text) {
      indices = [0];
      if (typeof Intl.Segmenter === 'function') {
        let offset = 0;
        for (const { segment, index } of new Intl.Segmenter('ml', {
          granularity: 'grapheme',
        }).segment(text)) {
          if (segment === segment.normalize())
            for (let i = 1; i < segment.length; i++) indices[offset + i] = index + i;
          offset += segment.normalize().length;
          indices[offset] = index + segment.length;
        }
      } else
        for (let i = 1; i <= text.length; i++) indices[text.slice(0, i).normalize().length] = i;
    }
    for (const match of normalized.matchAll(rx)) {
      const start = indices ? indices[match.index] : match.index,
        end = indices ? indices[match.index + match[0].length] : match.index + match[0].length;
      if (start == null || end == null) continue;
      if (
        whole &&
        (/[\p{L}\p{N}\p{M}_]$/u.test(text.slice(0, start)) ||
          /^[\p{L}\p{N}\p{M}_]/u.test(text.slice(end)))
      )
        continue;
      let group;
      if (spans) {
        group = spans.filter((s) => s.end > start && s.start < end);
        if (!group.length) continue;
      }
      results.push({ start, end, group, object, text });
      requireThat(results.length <= 2000, 'More than 2,000 matches. Use a narrower search.');
    }
  }
  const removed = new Set(model.deleted);
  let spans = [],
    line = '',
    previous;
  const flush = () => {
    if (spans.length) find(line, spans);
    spans = [];
    line = '';
  };
  for (const w of words) {
    if (previous && previous.line !== w.line) flush();
    if (removed.has(w.id)) {
      flush();
      continue;
    }
    if (line) line += ' ';
    spans.push({ word: w, start: line.length, end: line.length + w.text.length });
    line += w.text;
    previous = w;
  }
  flush();
  model.objects.forEach((o, i) => {
    if (o.kind === 'text') find(o.text, null, i);
  });
  return results;
}
export function substitute(model, hits, value) {
  const objects = model.objects.slice(),
    deleted = model.deleted.slice();
  const batches = [];
  for (const hit of hits) {
    const last = batches.at(-1);
    if (
      last &&
      (hit.group ? last.group?.at(-1).word === hit.group[0].word : last.object === hit.object)
    ) {
      last.hits.push(hit);
      if (hit.group) last.group.push(...hit.group.slice(1));
    } else batches.push({ ...hit, group: hit.group?.slice(), hits: [hit] });
  }
  for (const batch of batches) {
    const { group, object, hits } = batch;
    const from = group ? group[0].start : 0,
      to = group ? group.at(-1).end : batch.text.length;
    let text = '',
      pos = from;
    for (const h of hits) {
      text += batch.text.slice(pos, h.start) + value;
      pos = h.end;
    }
    text += batch.text.slice(pos, to);
    requireThat(text.length <= 4000, 'Replacement too long. Use shorter text.');
    if (group) {
      const words = group.map((s) => s.word);
      deleted.push(...words.map((w) => w.id));
      if (text.trim()) objects.push(replaceLabel(words, text, model.geo));
    } else {
      const old = objects[object];
      if (!text.trim()) objects[object] = null;
      else {
        const next = label({ ...old, text }, model.geo);
        next.w = Math.min(next.w, old.w);
        next.h = Math.min(next.h, old.h);
        objects[object] = placed({ ...next, x: old.x, y: old.y }, model.geo);
      }
    }
  }
  return { ...model, objects: objects.filter(Boolean), deleted };
}

// The clipboard and image previews belong only to this editor session.
export async function readImage(file, remaining) {
  requireThat(file.size <= (mobile ? 16 : 48) * 1048576, 'Choose a smaller image.');
  requireThat(/\.(png|jpe?g|webp)$/i.test(file.name), 'Choose a PNG, JPEG or WebP image.');
  requireThat(remaining >= 20000, 'Image limit reached. Save and reopen your edited PDF.');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const c = canvasFor(
      bitmap.width,
      bitmap.height,
      1,
      Math.min(remaining, mobile ? 1200000 : 3600000)
    );
    c.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  } finally {
    bitmap.close();
  }
}
export function cleanImage(source, target, remove, threshold, preview) {
  const s = preview ? Math.min(1, 640 / Math.max(source.width, source.height)) : 1;
  target.width = Math.max(1, Math.round(source.width * s));
  target.height = Math.max(1, Math.round(source.height * s));
  const ctx = target.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, target.width, target.height);
  if (!remove) return;
  const img = ctx.getImageData(0, 0, target.width, target.height),
    d = img.data;
  // Unmatte light paper while retaining the source alpha and colored ink.
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.min(d[i], d[i + 1], d[i + 2]);
    const a = clamp((threshold - v) / 65, 0, 1);
    d[i + 3] *= a;
    if (a > 0 && a < 1) for (let j = 0; j < 3; j++) d[i + j] = 255 - (255 - d[i + j]) / a;
    if (!d[i + 3]) d[i] = d[i + 1] = d[i + 2] = 0;
  }
  ctx.putImageData(img, 0, 0);
}
export function snap(position, geo, others, scale) {
  const o = { ...position },
    guides = [];
  for (const [key, len] of [
    ['x', 'w'],
    ['y', 'h'],
  ]) {
    let distance = Math.min(9, 5 / scale),
      line,
      delta = 0;
    for (const ref of [{ x: 0, y: 0, ...geo }, ...others]) {
      for (const fraction of [0, 0.5, 1]) {
        const target = ref[key] + fraction * ref[len];
        for (const offset of [0, 0.5, 1]) {
          const change = target - o[key] - offset * o[len];
          if (
            Math.abs(change) < distance &&
            o[key] + change >= 0 &&
            o[key] + change + o[len] <= geo[len]
          ) {
            distance = Math.abs(change);
            line = target;
            delta = change;
          }
        }
      }
    }
    if (line !== undefined) {
      o[key] += delta;
      guides.push({ key, line });
    }
  }
  return { o, guides };
}
export function paintGuides(c, geo, guides, scale) {
  c.save();
  c.lineWidth = 1.3 / scale;
  c.strokeStyle = '#dc2688';
  c.setLineDash([5 / scale, 3 / scale]);
  for (const { key, line } of guides) {
    c.beginPath();
    if (key === 'x') {
      c.moveTo(line, 0);
      c.lineTo(line, geo.h);
    } else {
      c.moveTo(0, line);
      c.lineTo(geo.w, line);
    }
    c.stroke();
  }
  c.restore();
}
