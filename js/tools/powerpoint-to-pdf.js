import { newPdf, canvasFor, addPicture, release, savePdf, requireThat, LIMIT, tick } from '../core.js';
import { checkPackage } from '../print.js';
import { quality } from '../fields.js';
export const fields = [quality];
export const note =
  'PPTX only. Renders slide text, simple shapes and embedded raster images. Layouts are approximate. Charts, effects, masters and animations may differ.';
const all = (el, tag) => [...(el?.getElementsByTagNameNS('*', tag) || [])];
const first = (el, tag) => el?.getElementsByTagNameNS('*', tag)[0];
const attr = (el, key) => el?.getAttribute(key);
const unit = (el, key) => Number(attr(el, key)) / 12700;
const color = (el, fallback) => {
  const hex = attr(first(el, 'srgbClr'), 'val');
  return /^[a-f0-9]{6}$/i.test(hex) ? '#' + hex : fallback;
};
const relId = (el) =>
  el?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
  attr(el, 'r:id');
function path(base, target) {
  const u = new URL(target || '', new URL(base, 'https://package.invalid/'));
  return decodeURIComponent(u.pathname.slice(1));
}
async function xml(zip, name) {
  const file = zip.file(name);
  if (!file) return null;
  return new DOMParser().parseFromString(await file.async('string'), 'application/xml');
}
async function rels(zip, name) {
  const r = await xml(zip, name.replace(/([^/]+)$/, '_rels/$1.rels'));
  return Object.fromEntries(
    all(r, 'Relationship')
      .filter((el) => attr(el, 'TargetMode') !== 'External')
      .map((el) => [attr(el, 'Id'), path(name, attr(el, 'Target'))])
  );
}
function textShape(ctx, el, x, y, w, h) {
  const paragraphs = all(el, 'p');
  for (const p of paragraphs) {
    const text = all(p, 't')
      .map((t) => t.textContent)
      .join('');
    if (!text.trim()) continue;
    const r = first(p, 'rPr') || first(p, 'defRPr');
    const size = Number(attr(r, 'sz')) / 100 || Math.min(24, h * 0.6);
    ctx.fillStyle = color(r, '#1d2340');
    ctx.textBaseline = 'top';
    ctx.font = (attr(r, 'b') === '1' ? 'bold ' : '') + size + 'px Arial,sans-serif';
    ctx.textAlign = { ctr: 'center', r: 'right' }[attr(first(p, 'pPr'), 'algn')] || 'left';
    const lx = ctx.textAlign === 'left' ? x + 4 : ctx.textAlign === 'right' ? x + w - 4 : x + w / 2;
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width > w - 8) {
        lines.push(line);
        line = '';
      }
      line += (line ? ' ' : '') + word;
    }
    lines.push(line);
    for (const l of lines) {
      ctx.fillText(l, lx, y + 3, Math.max(1, w - 8));
      y += size * 1.18;
    }
  }
}
export async function run(job) {
  const zip = await checkPackage(job.file);
  const pathMain = 'ppt/presentation.xml',
    pres = await xml(zip, pathMain),
    links = await rels(zip, pathMain);
  const size = first(pres, 'sldSz'),
    width = unit(size, 'cx') || 960,
    height = unit(size, 'cy') || 540;
  const slides = all(pres, 'sldId')
    .map((id) => links[relId(id)])
    .filter(Boolean);
  requireThat(
    slides.length && slides.length <= LIMIT.pages,
    'No slides found, or this presentation exceeds the page limit.'
  );
  const doc = await newPdf();
  let used = 0;
  for (const [i, path] of slides.entries()) {
    job.report('Drawing slide ' + (i + 1), i / slides.length);
    const slide = await xml(zip, path),
      links = await rels(zip, path);
    const c = canvasFor(width, height, 2),
      ctx = c.getContext('2d');
    try {
      ctx.scale(c.width / width, c.height / height);
      ctx.fillStyle = color(first(slide, 'bg'), '#ffffff');
      ctx.fillRect(0, 0, width, height);
      let fallbackY = height * 0.08;
      for (const el of Array.from(slide.getElementsByTagName('*')).filter((el) =>
        ['pic', 'sp', 'graphicFrame'].includes(el.localName)
      )) {
        const tr = first(el, 'xfrm'),
          off = first(tr, 'off'),
          ext = first(tr, 'ext');
        const x = off ? unit(off, 'x') : width * 0.07,
          y = off ? unit(off, 'y') : fallbackY;
        const w = unit(ext, 'cx') || width * 0.86,
          h = unit(ext, 'cy') || height * 0.15;
        const bg = first(first(el, 'spPr'), 'solidFill');
        if (bg) {
          ctx.fillStyle = color(bg, '#eef0fd');
          ctx.fillRect(x, y, w, h);
        }
        const image = links[attr(first(el, 'blip'), 'r:embed')];
        if (image && /\.(png|jpe?g|gif|webp)$/i.test(image) && zip.file(image)) {
          const bitmap = await createImageBitmap(await zip.file(image).async('blob'));
          ctx.drawImage(bitmap, x, y, w, h);
          bitmap.close();
        }
        textShape(ctx, el, x, y, w, h);
        if (!off) fallbackY += h + 8;
      }
      const pic = await addPicture(doc, c, width, height, +job.options.quality);
      requireThat(
        (used += pic.length) < LIMIT.bytes,
        'Reduce the number of slides or the image quality.'
      );
    } finally {
      release(c);
    }
    await tick();
  }
  return savePdf(job.file, 'presentation', doc);
}
