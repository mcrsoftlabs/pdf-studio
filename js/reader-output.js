import {
  openPdf,
  savePdf,
  download,
  render,
  release,
  toBlob,
  LIMIT,
  tick,
  requireThat,
} from './core.js';

// Annotations are separate from page content. Map all four corners even on
// cropped or rotated pages. Supply appearances for viewers that need them.
export async function exportNotes(file, marks, signal) {
  const doc = await openPdf(file);
  const ctx = doc.context;
  const { PDFName, PDFHexString } = PDFLib;
  for (const m of marks) {
    signal.throwIfAborted();
    const page = doc.getPage(m.i);
    const points = m.points;
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const x = Math.min(...xs),
      y = Math.min(...ys),
      right = Math.max(...xs),
      top = Math.max(...ys);
    const w = right - x,
      h = top - y;
    const color = m.kind === 'Note' ? [1, 0.77, 0.12] : m.color;
    const params = {
      Type: 'Annot',
      Subtype: m.kind === 'Note' ? 'Text' : m.kind,
      Rect: [x, y, right, top],
      C: color,
      F: 4,
      P: page.ref,
    };
    const ink = color.join(' ');
    let ops = '';
    if (m.kind === 'Note') {
      params.Contents = PDFHexString.fromText(m.text);
      params.Name = 'Comment';
      ops =
        ink +
        ' rg 0 0 ' +
        w +
        ' ' +
        h +
        ' re f 0.2 g ' +
        [0.35, 0.6].map((t) => [w * 0.2, h * t, w * 0.6, h * 0.08, 're f'].join(' ')).join(' ');
    } else {
      params.QuadPoints = points.flat();
      if (m.kind === 'Highlight') {
        params.CA = 0.4;
        ops = '/GS gs ' + ink + ' rg 0 0 ' + w + ' ' + h + ' re f';
      } else {
        const start = m.kind === 'Underline' ? 0.91 : 0.5;
        const point = (k) =>
          points[k].map((a, j) => a + (points[k + 2][j] - a) * start - (j ? y : x)).join(' ');
        ops = ink + ' RG 1.25 w ' + point(0) + ' m ' + point(1) + ' l S';
      }
    }
    const appearance = ctx.flateStream(ops, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, w, h],
      Resources: { ExtGState: { GS: { Type: 'ExtGState', ca: 0.4, BM: 'Multiply' } } },
    });
    params.AP = { N: ctx.register(appearance) };
    const key = PDFName.of('Annots');
    if (!page.node.has(key)) page.node.set(key, ctx.obj([]));
    page.node.lookup(key).push(ctx.register(ctx.obj(params)));
  }
  const out = await savePdf(file, 'annotated', doc);
  signal.throwIfAborted();
  download(out);
}

// Render one sheet at a time. Keep only encoded images between pages.
export async function printPages(pdf, indices, marks, signal, status) {
  const host = document.createElement('div');
  host.className = 'rd-print';
  const urls = [];
  let bytes = 0;
  function cleanup() {
    host.remove();
    urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
    window.removeEventListener('afterprint', cleanup);
  }
  signal.addEventListener('abort', cleanup, { once: true });
  try {
    document.body.append(host);
    for (const [k, i] of indices.entries()) {
      status('Preparing print · ' + (k + 1) + ' / ' + indices.length);
      signal.throwIfAborted();
      const page = await pdf.getPage(i + 1);
      const { canvas } = await render(page, 2, Math.min(3400000, LIMIT.pixels));
      try {
        const c = canvas.getContext('2d');
        for (const m of marks.filter((m) => m.i === i)) {
          const x = m.x * canvas.width,
            y = m.y * canvas.height,
            w = m.w * canvas.width,
            h = m.h * canvas.height;
          c.fillStyle = m.kind === 'Note' ? '#ffc51e' : m.hex;
          c.globalAlpha = m.kind === 'Highlight' ? 0.4 : 1;
          if (['Note', 'Highlight'].includes(m.kind)) c.fillRect(x, y, w, h);
          else c.fillRect(x, y + h * (m.kind === 'Underline' ? 0.91 : 0.5), w, 2);
        }
        const blob = await toBlob(canvas, 'image/jpeg', 0.94);
        signal.throwIfAborted();
        requireThat((bytes += blob.size) < LIMIT.bytes, 'Choose a smaller print range.');
        const img = new Image();
        img.src = URL.createObjectURL(blob);
        urls.push(img.src);
        host.append(img);
        await img.decode();
      } finally {
        release(canvas);
      }
      await tick();
    }
    signal.throwIfAborted();
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
  } catch (e) {
    cleanup();
    throw e;
  }
}
