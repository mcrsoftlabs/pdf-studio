// Recover named SMC glyphs only where PDFium reports a missing Unicode mapping.
// The codes are font-specific. Never apply one font's numeric IDs to another.
const letters = new Map(
  'k1 k2 k3 k4 ng ch1 ch2 ch3 ch4 nj t1 t2 t3 t4 nh th1 th2 th3 th4 n1 n2 p1 p2 p3 p4 m1 y1 r3 rh l3 lh zh v1 z1 sh s1 h1'
    .split(' ').map((key, i) => [key, String.fromCharCode(0xd15 + i)])
);
const suffix = { u1:'ു', u2:'ൂ', r1:'ൃ', r2:'ൄ', i1:'ി', i2:'ീ', a2:'ാ', xx:'്' };
const forms = { y2:'്യ', y2u1:'്യു', y2u2:'്യൂ', v2:'്വ', r4:'്ര', n1cil:'ൻ', nhcil:'ൺ', r3cil:'ർ', l3cil:'ൽ', lhcil:'ൾ', k1cil:'ൿ' };
function decode(name) {
  if (Object.hasOwn(forms, name)) return forms[name];
  const parts = name.match(/ch[1-4]|th[1-4]|ng|nj|nh|rh|lh|zh|sh|xx|[a-z][1-4]/g);
  if (!parts || parts.join('') !== name) return '';
  let end = '';
  if (Object.hasOwn(suffix, parts.at(-1))) end = suffix[parts.pop()];
  return parts.every(k => letters.has(k)) ? parts.map(k => letters.get(k)).join('്') + end : '';
}

// Read only the bounded TrueType 'post' format 2 table from the embedded subset.
function namesOf(view) {
  const u16 = i => view.getUint16(i), u32 = i => view.getUint32(i);
  const count = u16(4);
  if (count > 256) return;
  for (let i = 0; i < count; i++) {
    const pos = 12 + 16*i;
    if (u32(pos) !== 0x706f7374) continue;
    const start = u32(pos+8), end = start + u32(pos+12);
    if (end > view.byteLength || u32(start) !== 0x20000) return;
    const n = u16(start+32);
    let at = start + 34 + n*2;
    if (n > 8192 || at > end) return;
    const names = [];
    while (at < end && names.length < n) {
      const len = view.getUint8(at++);
      if (at+len > end) return;
      names.push(len <= 40 ? String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset+at,len)) : '');
      at += len;
    }
    const get = gid => gid < n ? names[u16(start+34+gid*2)-258] : '';
    // Materialize before freeing the WASM buffer or growing its memory.
    if ((get(217)==='k1' && get(249)==='v1') || (get(61)==='k1' && get(92)==='v1')) {
      return Array.from({length:n}, (_,i) => get(i));
    }
  }
}

export function recovery(pdf, memory, scratch, alloc) {
  const fonts = new Map();
  let budget = 12*1024*1024;
  function read(font) {
    if (!pdf.FPDFFont_GetFontData(font,0,0,scratch)) return;
    const len = memory.HEAPU32[scratch>>>2];
    if (!len || len > Math.min(budget, 4194304)) return;
    budget -= len;
    const ptr = alloc(len);
    try {
      if (pdf.FPDFFont_GetFontData(font,ptr,len,scratch))
        return namesOf(new DataView(memory.HEAPU8.buffer,ptr,len));
    } finally { memory.wasmExports.free(ptr); }
  }
  return (object, gid) => {
    if (!object || gid >= 8192) return '';
    const font = pdf.FPDFTextObj_GetFont(object);
    if (!font) return '';
    if (!fonts.has(font)) {
      try { fonts.set(font, read(font)); } catch { fonts.set(font, null); }
    }
    const name = fonts.get(font)?.[gid];
    return name ? decode(name) : '';
  };
}

// Some print drivers store left-hand vowel signs before the glyph cluster.
export function logicalOrder(s) {
  return s.replace(/[\x00-\x08\x0e-\x1f]/g,'').replace(/([െേൈ])([ക-ഹ](?:്[ക-ഹ])*)/gu, '$2$1').normalize('NFC');
}
