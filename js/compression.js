import { targetBytes, inspect, searchStatus, warning } from './compression-pro.js';
// Local compression controls, output review and sequential batch processing.
import {
  LOCAL,
  LIMIT,
  base,
  bytes,
  clamp,
  download,
  errorText,
  esc,
  openPdf,
  release,
  render,
  requireThat,
  savePdf,
  tick,
  toBlob,
  withView,
  zipLib,
} from './core.js';
import { valid, values } from './fields.js';
import { notice, state } from './ui.js';

const size = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + ' MB' : (n / 1000).toFixed(2) + ' KB');
const delta = (a, b) =>
  a === b
    ? 'Unchanged'
    : (Math.abs(1 - b / a) * 100).toFixed(1) + (b < a ? '% smaller' : '% larger');
const summary = (a, b) => size(a) + ' → ' + size(b) + ' · ' + delta(a, b);
const trial = new WeakMap();

// Lossless binary scan rows are packed MSB-first. No JPEG halos at text edges.
export async function monochrome(doc, canvas, view, o) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d');
  const image = ctx.getImageData(0, 0, w, h),
    d = image.data;
  const stride = Math.ceil(w / 8);
  const bits = o.tone === 'bw' ? new Uint8Array(stride * h) : null;
  for (let y = 0; y < h; y++)
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const g = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2] + 128) >> 8;
      if (bits) {
        if (g >= (o.threshold ?? 165)) bits[y * stride + (x >> 3)] |= 128 >> (x & 7);
      } else d[i] = d[i + 1] = d[i + 2] = g;
    }
  const { width, height } = view;
  const page = doc.addPage([width, height]);
  if (bits) {
    const stream = doc.context.flateStream(bits, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: w,
      Height: h,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 1,
    });
    const name = page.node.newXObject('Mono', doc.context.register(stream));
    page.pushOperators(
      PDFLib.pushGraphicsState(),
      PDFLib.concatTransformationMatrix(width, 0, 0, height, 0, 0),
      PDFLib.drawObject(name),
      PDFLib.popGraphicsState()
    );
    return stream.contents.length;
  }
  ctx.putImageData(image, 0, 0);
  const data = await bytes(await toBlob(canvas, 'image/jpeg', o.jpegPct / 100));
  page.drawImage(await doc.embedJpg(data), { width, height });
  return data.length;
}

async function stripInfo(file, out) {
  const doc = await openPdf(out.blob);
  const ctx = doc.context,
    key = PDFLib.PDFName.of('Metadata');
  for (const ref of [ctx.trailerInfo.Info, doc.catalog.get(key)])
    if (ref instanceof PDFLib.PDFRef) ctx.delete(ref);
  delete ctx.trailerInfo.Info;
  doc.catalog.delete(key);
  return savePdf(file, 'compressed', doc);
}
async function one(job, compress) {
  const { file, options: o, signal } = job;
  const cached = trial.get(file);
  if (cached?.key === JSON.stringify(o)) return cached.out;
  const start = performance.now();
  job.report('Checking the PDF and signature markers…', 0);
  const info = await inspect(file, signal);
  if (info.signed && !confirm(file.name + '\n' + warning + '\nContinue with a separate copy?'))
    throw Error('Signed document skipped by user.');
  signal.throwIfAborted();
  let out = await compress(job);
  signal.throwIfAborted();
  const dpi = out.dpi;
  const method = out.message;
  if (o.strip) {
    out = await stripInfo(file, out);
    out.message = 'Document Info and XMP removed. Other hidden data may remain.';
  } else out.message = method;
  const limit = o.level === 'target' ? targetBytes(o) : 0;
  const text = await searchStatus(out.blob, info, signal);
  if (
    info.text &&
    text === 'No selectable text detected' &&
    o.level === 'target' &&
    o.preserve !== false
  )
    throw Error('Could not confirm text retention. Try Lossless or keep the original.');
  const elapsed = ((performance.now() - start) / 1000).toFixed(2);
  out.stats = {
    Document: info.type,
    Original: size(file.size),
    Output: size(out.blob.size) + ' (' + out.blob.size.toLocaleString('en-US') + ' bytes)',
    'Space saved': delta(file.size, out.blob.size),
    ...(limit
      ? {
          Target: size(limit),
          'Target met': out.blob.size <= limit ? 'Yes' : 'No · adjust settings',
        }
      : {}),
    Resolution: dpi || 'Native / varies by image',
    'Text check': text,
    Processing: elapsed + ' s',
  };
  if (o.strip && limit)
    out.message += out.blob.size <= limit ? ' Target met.' : ' Target not reached.';
  if (
    info.signed &&
    (out.blob.size !== file.size || o.strip || o.level === 'scan' || o.level === 'manual')
  )
    out.message += ' Original signature may be invalid. Keep the signed source.';
  if (limit && out.blob.size > limit && o.preserve)
    out.message +=
      ' For a smaller image copy, disable Preserve text clarity. Check legibility before upload.';
  out.displaySize = size(out.blob.size);
  return out;
}
export async function processPDFs(job, compress) {
  const { files = [job.file], report, signal } = job;
  if (files.length < 2) {
    const out = await one(job, compress);
    return { ...out, review: (host) => review(host, [{ file: job.file, out }]) };
  }
  const Zip = await zipLib(),
    zip = new Zip(),
    rows = [];
  let total = 0,
    original = 0,
    failed = 0;
  for (const [i, file] of files.entries()) {
    signal?.throwIfAborted();
    const prefix = i + 1 + ' / ' + files.length + ' · ' + file.name + ' · ';
    report(prefix + 'Checking PDF', i / files.length);
    try {
      const out = await one(
        {
          ...job,
          file,
          files: [file],
          report: (message, p = 0) => report(prefix + message, (i + clamp(p, 0, 1)) / files.length),
        },
        compress
      );
      signal?.throwIfAborted();
      requireThat(
        total + out.blob.size <= LIMIT.bytes,
        'Batch output memory limit. Run separately.'
      );
      total += out.blob.size;
      original += file.size;
      const name = String(i + 1).padStart(3, '0') + '-' + base(file) + '-compressed.pdf';
      zip.file(name, out.blob);
      rows.push({ file, out, name });
    } catch (e) {
      if (signal?.aborted || e.name === 'AbortError') throw e;
      rows.push({ file, error: errorText(e) });
      failed++;
    }
    await tick();
  }
  requireThat(total > 0, 'No PDF processed. ' + rows[0].error);
  report('Packaging PDFs…', 0.99);
  zip.file(
    'compression-report.txt',
    rows
      .map((r) =>
        r.name
          ? r.name +
            ' | ' +
            summary(r.file.size, r.out.blob.size) +
            ' | ' +
            r.out.message +
            ' | ' +
            Object.entries(r.out.stats)
              .map(([k, v]) => k + ' ' + v)
              .join(' | ')
          : r.file.name + ' | Skipped: ' + r.error
      )
      .join('\r\n')
  );
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, () =>
    signal?.throwIfAborted()
  );
  return {
    blob,
    name: 'PDF-Studio-compressed.zip',
    message:
      files.length -
      failed +
      ' of ' +
      files.length +
      ' PDFs · ' +
      summary(original, total) +
      (failed ? ' · ' + failed + ' skipped. Review details below.' : ''),
    review: (host) => review(host, rows),
  };
}
function review(host, rows) {
  const panel = document.createElement('div');
  panel.className = 'compression-results';
  for (const { file, out, error } of rows) {
    const item = document.createElement('div');
    item.innerHTML =
      '<strong>' +
      esc(file.name) +
      '</strong><span>' +
      esc(error ? 'Skipped · ' + error : summary(file.size, out.blob.size)) +
      '</span>';
    if (out) {
      if (rows.length > 1) {
        const detail = document.createElement('small');
        detail.textContent = out.message;
        item.append(detail);
        const save = document.createElement('button');
        save.textContent = 'Save PDF';
        save.onclick = () => download(out);
        item.append(save);
      }
      const detail = document.createElement('details');
      detail.open = rows.length === 1;
      detail.className = 'cp-stats';
      detail.innerHTML =
        '<summary>Compression analysis</summary><dl>' +
        Object.entries(out.stats)
          .map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>')
          .join('') +
        '</dl>';
      item.append(detail);
      const compare = document.createElement('button');
      compare.textContent = 'Before / After';
      compare.onclick = () => comparePages(file, out.blob, host);
      item.append(compare);
      if (document.querySelector('#estimate-size')) {
        const adjust = document.createElement('button');
        adjust.textContent = 'Adjust & retry';
        adjust.onclick = () => {
          const level = document.querySelector('[data-key=level]');
          level?.scrollIntoView({ block: 'center' });
          level?.focus({ preventScroll: true });
        };
        item.append(adjust);
      }
    }
    panel.append(item);
  }
  host.querySelector('.done').append(panel);
}
function comparePages(file, blob, host, start = 1) {
  const dialog = document.createElement('dialog');
  dialog.className = 'compression-compare';
  dialog.innerHTML = `<div class="row"><strong>Before / After</strong><button data-close>Close</button></div>
 <p></p><div class="row"><button data-prev aria-label="Previous page">‹</button><span></span><button data-next aria-label="Next page">›</button><button data-zoom>Zoom in</button></div>
 <div class="row"><button data-layout aria-pressed="false">Slider view</button><label class="cp-slider" hidden>Original / Compressed <input aria-label="Comparison split" type="range" min="0" max="100" value="50"></label></div>
 <div class="compare-pair"><div>Original<section></section></div><div>Compressed<section></section></div></div><small role="status"></small>`;
  host.append(dialog);
  const q = (s) => dialog.querySelector(s),
    panes = [...dialog.querySelectorAll('section')];
  q('p').textContent = file.name + ' · ' + summary(file.size, blob.size);
  let page = start,
    total = 1;
  function clear() {
    for (const pane of panes) {
      pane.querySelectorAll('canvas').forEach(release);
      pane.replaceChildren();
    }
  }
  dialog.onclose = () => {
    clear();
    dialog.remove();
  };
  q('[data-close]').onclick = () => dialog.close();
  q('[data-zoom]').onclick = (e) => {
    e.target.textContent = dialog.classList.toggle('magnify') ? 'Fit' : 'Zoom in';
  };
  const split = q('.cp-slider input');
  const pair = q('.compare-pair');
  split.oninput = () => pair.style.setProperty('--cut', split.value + '%');
  q('[data-layout]').onclick = (e) => {
    const active = pair.classList.toggle('cp-slide');
    q('.cp-slider').hidden = !active;
    e.currentTarget.textContent = active ? 'Side by side' : 'Slider view';
    e.currentTarget.setAttribute('aria-pressed', String(active));
    for (const pane of panes) pane.scrollTo(0, 0);
  };
  panes.forEach(
    (pane, i) =>
      (pane.onscroll = () => {
        const other = panes[1 - i];
        if (other.scrollTop !== pane.scrollTop) other.scrollTop = pane.scrollTop;
        if (other.scrollLeft !== pane.scrollLeft) other.scrollLeft = pane.scrollLeft;
      })
  );
  async function draw() {
    clear();
    q('[data-prev]').disabled = q('[data-next]').disabled = true;
    q('small').textContent = 'Rendering…';
    try {
      for (const [i, src] of [file, blob].entries()) {
        if (!dialog.isConnected || !dialog.open) return;
        await withView(src, async (pdf) => {
          total = pdf.numPages;
          const p = await pdf.getPage(page);
          const { canvas } = await render(p, 2.25, Math.min(1900000, LIMIT.pixels / 2));
          if (!dialog.open || !dialog.isConnected) release(canvas);
          else panes[i].append(canvas);
        });
      }
      q('small').textContent =
        'Inspect details with zoom. In slider view, drag the divider control to compare the same area.';
    } catch (e) {
      q('small').textContent = errorText(e);
    }
    q('span').textContent = page + ' / ' + total;
    q('[data-prev]').disabled = page <= 1;
    q('[data-next]').disabled = page >= total;
  }
  q('[data-prev]').onclick = () => {
    page--;
    draw();
  };
  q('[data-next]').onclick = () => {
    page++;
    draw();
  };
  dialog.showModal();
  draw();
}

export function smartPanel({ form, files, signal, extra, stage, fields, run }) {
  const storage = 'compression.presets';
  let presets = LOCAL.get(storage, []);
  if (!Array.isArray(presets)) presets = [];
  extra.innerHTML = `<div class="smart-pdf">
 <label class="field"><span>Saved settings</span><select id="compression-preset"><option value="">Choose a preset</option></select></label>
 <div class="row"><button type="button" id="preset-save">Save settings</button><button type="button" id="preset-delete">Delete</button></div>
 <p class="note">Settings stay on this device. Metadata removal covers document Info and XMP only.</p>
 <label class="field" ${files.length === 1 ? 'hidden' : ''}><span>Estimate for</span><select id="estimate-file"></select></label>
 <button type="button" class="full" id="estimate-size">Estimate size &amp; preview</button>
 <small role="status"></small></div>`;
  const find = (s) => extra.querySelector(s),
    select = find('#compression-preset'),
    pick = find('#estimate-file'),
    estimate = find('#estimate-size'),
    message = find('small');
  files.forEach((f, i) => pick.add(new Option(i + 1 + '. ' + f.name, i)));
  if (files.length > 1) {
    document.querySelector('#run').textContent = 'Compress ' + files.length + ' PDFs · ZIP';
    form.querySelector('.target-meta').children[4].textContent = 'First PDF pages';
  }
  function list(i = '') {
    select.length = 1;
    presets.forEach((p, k) => select.add(new Option(p.name, k)));
    select.value = String(i);
    find('#preset-delete').disabled = select.value === '';
  }
  list();
  select.onchange = () => {
    find('#preset-delete').disabled = !select.value;
    const preset = presets[select.value];
    if (!preset) return;
    for (const field of fields) {
      const node = form.querySelector('[data-key="' + field.key + '"]');
      const value = preset.settings[field.key] ?? field.value;
      if (node.type === 'checkbox') node.checked = value;
      else node.value = value;
      if (node.type === 'range') node.oninput();
    }
    for (const item of form.querySelectorAll('[name=target-size]'))
      item.checked = item.value === form.querySelector('[data-key=target]').value;
    form.dispatchEvent(new Event('change', { bubbles: true }));
  };
  find('#preset-save').onclick = () => {
    if (!valid(form)) return;
    const name = prompt('Name these compression settings', presets[select.value]?.name || '')
      ?.trim()
      .slice(0, 50);
    if (!name) return;
    const next = presets.filter((p) => p.name !== name);
    if (next.length !== presets.length && !confirm('Replace preset “' + name + '”?')) return;
    next.push({ name, settings: values(form) });
    if (!LOCAL.set(storage, next)) return notice('Local storage unavailable.');
    presets = next;
    list(next.length - 1);
    notice('Settings saved');
  };
  find('#preset-delete').onclick = () => {
    if (!select.value || !confirm('Delete the selected preset?')) return;
    const next = presets.filter((_, i) => i !== +select.value);
    if (!LOCAL.set(storage, next)) return notice('Local storage unavailable.');
    presets = next;
    list();
  };
  let cachedFile, current;
  function reset() {
    if (cachedFile) trial.delete(cachedFile);
    cachedFile = null;
    message.textContent = '';
  }
  form.addEventListener('input', reset);
  form.addEventListener('change', reset);
  signal.addEventListener(
    'abort',
    () => {
      current?.abort();
      reset();
    },
    { once: true }
  );
  estimate.onclick = async () => {
    if (current) {
      current.abort();
      return;
    }
    if (!valid(form) || state.busy) return;
    const file = files[+pick.value],
      options = values(form);
    const job = (current = new AbortController());
    const nodes = [
      ...document.querySelectorAll('#files button,#form input,#form select,#form button,#run'),
    ].filter((n) => n !== estimate && !n.disabled);
    nodes.forEach((n) => (n.disabled = true));
    estimate.textContent = 'Cancel estimate';
    try {
      const { review: unused, ...out } = await run({
        file,
        files: [file],
        options,
        signal: job.signal,
        report: (text) => {
          job.signal.throwIfAborted();
          message.textContent = text;
        },
      });
      job.signal.throwIfAborted();
      cachedFile = file;
      trial.set(file, { key: JSON.stringify(options), out });
      message.textContent =
        'Estimated output · ' + summary(file.size, out.blob.size) + ' · ' + out.message;
      comparePages(file, out.blob, extra, file === files[0] ? (stage.index ?? 0) + 1 : 1);
    } catch (e) {
      message.textContent = job.signal.aborted ? 'Estimate cancelled.' : errorText(e);
    } finally {
      nodes.forEach((n) => (n.disabled = false));
      current = null;
      estimate.textContent = 'Estimate size & preview';
    }
  };
}
