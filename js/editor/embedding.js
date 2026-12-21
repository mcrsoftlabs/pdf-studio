// Shape locally. A PDF character represents one HarfBuzz cluster, not one
// visual glyph. Compose multi-glyph clusters in the embedded TrueType copy
// so reordered vowels and conjuncts have one unambiguous ToUnicode entry.
import * as hb from '../../lib/harfbuzz/index.mjs';
import { url } from '../core.js';
const view = (b) => new DataView(b.buffer, b.byteOffset, b.length);
const align = (n) => (n + 3) & ~3;
function concat(parts) {
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
function checksum(b) {
  let s = 0;
  const d = view(b);
  for (let i = 0; i < b.length; i += 4) s += d.getUint32(i);
  return s >>> 0;
}
function compose(original, clusters) {
  const src = view(original),
    tables = {},
    count = src.getUint16(4);
  for (let i = 12; i < 12 + 16 * count; i += 16) {
    const tag = String.fromCharCode(...original.slice(i, i + 4)),
      off = src.getUint32(i + 8);
    tables[tag] = original.slice(off, off + src.getUint32(i + 12));
  }
  const { head, hhea, hmtx, maxp, loca, glyf } = tables;
  const hd = view(head),
    hh = view(hhea),
    mx = view(maxp),
    hm = view(hmtx),
    loc = view(loca);
  const n = mx.getUint16(4),
    long = hd.getInt16(50),
    m = hh.getUint16(34);
  const extra = clusters.filter((c) => c.parts.length > 1 || c.parts[0].x || c.parts[0].y);
  if (!extra.length) return original;
  if (n + extra.length > 65534)
    throw Error('Too many different text clusters. Save fewer pages at once.');
  const offsets = new Uint8Array(4 * (n + extra.length + 1)),
    metrics = new Uint8Array(4 * (n + extra.length));
  const of = view(offsets),
    mt = view(metrics);
  for (let i = 0; i < n; i++) {
    of.setUint32(i * 4, long ? loc.getUint32(i * 4) : 2 * loc.getUint16(i * 2));
    mt.setUint16(i * 4, hm.getUint16(4 * Math.min(i, m - 1)));
    mt.setInt16(i * 4 + 2, hm.getInt16(i < m ? 4 * i + 2 : 4 * m + 2 * (i - m)));
  }
  const pieces = [glyf, new Uint8Array(align(glyf.length) - glyf.length)];
  let cursor = align(glyf.length),
    index = n;
  for (const c of extra) {
    const glyph = new Uint8Array(align(10 + 8 * c.parts.length)),
      g = view(glyph);
    g.setInt16(0, -1);
    let left = Infinity,
      bottom = Infinity,
      right = -Infinity,
      top = -Infinity;
    c.parts.forEach(({ id, x, y }, i) => {
      const p = 10 + 8 * i;
      g.setUint16(p, 3 + (i + 1 < c.parts.length ? 32 : 0));
      g.setUint16(p + 2, id);
      g.setInt16(p + 4, x);
      g.setInt16(p + 6, y);
      const pos = of.getUint32(id * 4);
      const end = id === n - 1 ? glyf.length : of.getUint32(4 * id + 4);
      if (end - pos < 10) return;
      const d = view(glyf);
      left = Math.min(left, x + d.getInt16(pos + 2));
      bottom = Math.min(bottom, y + d.getInt16(pos + 4));
      right = Math.max(right, x + d.getInt16(pos + 6));
      top = Math.max(top, y + d.getInt16(pos + 8));
    });
    if (!Number.isFinite(left)) left = bottom = right = top = 0;
    if (left < -32768 || right > 32767 || bottom < -32768 || top > 32767 || c.advance > 65535)
      throw Error('Text cluster too long. Separate repeated combining marks.');
    [left, bottom, right, top].forEach((v, i) => g.setInt16(2 + i * 2, v));
    c.gid = index;
    mt.setUint16(index * 4, c.advance);
    mt.setInt16(index * 4 + 2, left);
    of.setUint32(index++ * 4, cursor);
    pieces.push(glyph);
    cursor += glyph.length;
    mx.setUint16(28, Math.max(mx.getUint16(28), c.parts.length));
  }
  of.setUint32(index * 4, cursor);
  hd.setInt16(50, 1);
  hd.setUint32(8, 0);
  mx.setUint16(4, index);
  hh.setUint16(34, index);
  mx.setUint16(30, mx.getUint16(30) + 1);
  for (const i of [10, 12])
    mx.setUint16(
      i,
      Math.min(65535, Math.max(mx.getUint16(i), mx.getUint16(i - 4)) * mx.getUint16(28))
    );
  tables.glyf = concat(pieces);
  tables.loca = offsets;
  tables.hmtx = metrics;
  tables.post = tables.post.slice(0, 32);
  view(tables.post).setUint32(0, 0x30000);
  delete tables.DSIG;
  const tags = Object.keys(tables).sort(),
    len = tags.length,
    k = Math.floor(Math.log2(len));
  const out = new Uint8Array(12 + 16 * len + tags.reduce((s, t) => s + align(tables[t].length), 0)),
    d = view(out);
  d.setUint32(0, 65536);
  [len, 16 << k, k, 16 * len - (16 << k)].forEach((v, i) => d.setUint16(4 + 2 * i, v));
  let pos = 12 + 16 * len,
    headAt;
  tags.forEach((tag, i) => {
    const p = 12 + i * 16,
      b = tables[tag];
    if (tag === 'head') headAt = pos;
    out.set(new TextEncoder().encode(tag), p);
    out.set(b, pos);
    d.setUint32(p + 4, checksum(out.subarray(pos, pos + align(b.length))));
    d.setUint32(p + 8, pos);
    d.setUint32(p + 12, b.length);
    pos += align(b.length);
  });
  d.setUint32(headAt + 8, 0xb1b0afba - checksum(out));
  return out;
}
const hex = (n) => n.toString(16).padStart(4, '0');
function unicodeMap(chars) {
  let body =
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n';
  for (let i = 0; i < chars.length; i += 100) {
    const group = chars.slice(i, i + 100);
    body += group.length + ' beginbfchar\n';
    for (const c of group)
      body +=
        '<' +
        hex(c.cid) +
        '> <' +
        c.str
          .split('')
          .map((s) => hex(s.charCodeAt(0)))
          .join('') +
        '>\n';
    body += 'endbfchar\n';
  }
  return body + 'endcmap CMapName currentdict /CMap defineresource pop end end';
}
const files = {
  'Anek Malayalam': 'AnekMalayalam',
  Meera: 'Meera-Regular',
  'Noto Sans Malayalam': 'NotoSansMalayalam-Regular',
  Manjari: 'Manjari',
  'Noto Serif Malayalam': 'NotoSerifMalayalam',
};
const cache = new Map();
async function load(name) {
  if (!cache.has(name))
    cache.set(
      name,
      (async () => {
        const r = await fetch(url('fonts/' + name + '.ttf'));
        if (!r.ok) throw Error('Open the editor online once to cache fonts.');
        const raw = await r.arrayBuffer(),
          face = new hb.Face(new hb.Blob(raw)),
          font = new hb.Font(face);
        return { font, raw: new Uint8Array(raw), upem: face.upem };
      })().catch((e) => {
        cache.delete(name);
        throw e;
      })
    );
  return cache.get(name);
}
export function preload() {
  return Promise.allSettled(
    [
      'AnekMalayalam-400',
      'AnekMalayalam-700',
      'Meera-Regular',
      'NotoSansMalayalam-Regular',
      'Manjari-400',
      'Manjari-700',
      'NotoSerifMalayalam-400',
      'NotoSerifMalayalam-700',
    ].map(load)
  );
}
function pack(doc, fonts, name, loaded) {
  const key = 'unicode:' + name;
  if (fonts.has(key)) return fonts.get(key);
  const obj = { ...loaded, name, ref: doc.context.nextRef(), map: new Map() };
  fonts.set(key, obj);
  return obj;
}
function shape(font, s) {
  const b = new hb.Buffer();
  b.addText(s);
  b.guessSegmentProperties();
  hb.shape(font, b);
  const groups = [];
  for (const g of b.getGlyphInfosAndPositions()) {
    if (!g.codepoint) return null;
    if (groups.at(-1)?.start !== g.cluster)
      groups.push({ start: g.cluster, parts: [], advance: 0 });
    const a = groups.at(-1);
    a.parts.push({ id: g.codepoint, x: a.advance + g.xOffset, y: g.yOffset });
    a.advance += g.xAdvance;
  }
  return groups.map((a, i) => ({
    ...a,
    str: s.slice(a.start, groups[i + 1]?.start),
    gid: a.parts[0].id,
  }));
}
export async function encodeLines(doc, fonts, o, lines) {
  let main = files[o.face] || 'NotoSansMalayalam-Regular';
  if (!main.endsWith('Regular')) main += o.bold ? '-700' : '-400';
  const result = [];
  for (const line of lines) {
    const runs = [];
    for (const part of line.match(/[\u0d00-\u0d7f\u200c\u200d]+|[^\u0d00-\u0d7f\u200c\u200d]+/gu) ||
      []) {
      let name = o.face === 'Anek Malayalam' || /[\u0d00-\u0d7f]/.test(part) ? main : 'Meera-Regular';
      let font = pack(doc, fonts, name, await load(name)),
        groups = shape(font.font, part);
      if (!groups) return null;
      let codes = '',
        width = 0;
      for (const g of groups) {
        const key = JSON.stringify([g.str, g.parts, g.advance]);
        if (font.map.size >= 65534 || g.str.length > 255)
          throw Error(
            'Too many unique characters or an oversized text cluster. Split the text and try again.'
          );
        if (!font.map.has(key)) font.map.set(key, { ...g, cid: font.map.size + 1 });
        const c = font.map.get(key);
        codes += hex(c.cid);
        width += (c.advance * o.size) / font.upem;
      }
      runs.push({ font, codes, width });
    }
    result.push(runs);
  }
  return result;
}
export function finishFonts(doc, fonts) {
  const ctx = doc.context,
    stream = (data, dict) => ctx.register(ctx.flateStream(data, dict));
  for (const [key, font] of fonts) {
    if (typeof key !== 'string' || !key.startsWith('unicode:') || !font.map.size) continue;
    const chars = [...font.map.values()],
      ttf = compose(font.raw, chars),
      name = font.name;
    const mapping = new Uint8Array(2 * (chars.length + 1)),
      d = view(mapping);
    for (const c of chars) d.setUint16(2 * c.cid, c.gid);
    const descriptor = ctx.register(
      ctx.obj({
        Type: 'FontDescriptor',
        FontName: name,
        Flags: 4,
        FontBBox: [-1500, -1000, 3500, 2000],
        ItalicAngle: 0,
        Ascent: 950,
        Descent: -300,
        CapHeight: 700,
        StemV: 80,
        FontFile2: stream(ttf, { Length1: ttf.length }),
      })
    );
    const cid = ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'CIDFontType2',
        BaseFont: name,
        CIDSystemInfo: {
          Registry: PDFLib.PDFString.of('Adobe'),
          Ordering: PDFLib.PDFString.of('Identity'),
          Supplement: 0,
        },
        FontDescriptor: descriptor,
        CIDToGIDMap: stream(mapping),
        W: [1, chars.map((c) => (1000 * c.advance) / font.upem)],
      })
    );
    ctx.assign(
      font.ref,
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: name,
        Encoding: 'Identity-H',
        DescendantFonts: [cid],
        ToUnicode: stream(unicodeMap(chars)),
      })
    );
  }
}
