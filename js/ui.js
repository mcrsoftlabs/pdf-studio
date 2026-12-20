import {
  $,
  esc,
  sizeOf,
  outputFile,
  download,
  errorText,
  checkFiles,
  tick,
  requireThat,
} from './core.js';
import { icon } from './icons.js';
export const state = { files: [], busy: false, drop: null, output: null };
let timer;
export function notice(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 4300);
}
export const toolIcon = (t, size = 24) =>
  `<span class="tile ${t.tone}">${icon(t.symbol, size)}</span>`;
export const button = (id, key, label, cls = '') =>
  `<button type="button" class="${cls}" id="${id}">${icon(key)}${esc(label)}</button>`;
export function chooseFiles(accept, multiple, handler, camera = false) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  if (camera) input.setAttribute('capture', 'environment');
  input.onchange = () => {
    if (input.files.length) handler([...input.files]);
  };
  input.click();
}
export const isPdf = (f) => /\.pdf$/i.test(f.name);
export function compatible(file, accept) {
  return accept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext));
}
export function acceptBatch(files, accept, multi, append = false) {
  try {
    requireThat(
      files.every((f) => compatible(f, accept)),
      'Choose a supported file • ' + accept
    );
    requireThat(multi || files.length === 1, 'Choose a single file for this tool.');
    const batch = append ? [...state.files, ...files] : files;
    checkFiles(batch);
    state.files = batch;
    state.output = null;
    return true;
  } catch (e) {
    notice(errorText(e));
    return false;
  }
}
export function dropzone(t, handler) {
  const host = $('#dropzone');
  const label =
    t.accept === '.pdf'
      ? t.multi
        ? 'Choose PDFs'
        : 'Choose PDF'
      : 'Choose ' + (t.multi ? 'images' : 'file');
  host.innerHTML = `<div class="big-symbol">${icon('file-up', 34)}</div><h2>Drop ${t.multi ? 'files' : 'a file'} here</h2>
    <p>${esc(t.accept.toUpperCase().replaceAll(',', '  ·  '))}</p><div class="row center">
    ${button('select-file', 'folder-open', label, 'primary')}${t.id === 'scan' ? button('camera', 'camera', 'Camera') : ''}</div>
    <small>${icon('shield-check', 16)} Files stay on this device</small>`;
  $('#select-file').onclick = () => chooseFiles(t.accept, t.multi, handler);
  if ($('#camera')) $('#camera').onclick = () => chooseFiles('image/*', false, handler, true);
}
export const fileInfo = (f) =>
  `<span class="filemark">${icon('file-text', 22)}</span><div class="filename"><b title="${esc(f.name)}">${esc(f.name)}</b><small>${sizeOf(f.size)}</small></div>`;
export function listFiles(host, t, rerender, add) {
  host.innerHTML = `<div class="file-list">${state.files
    .map(
      (file, i) => `<div class="file" data-i="${i}">${fileInfo(file)}
    <div class="row tiny">${t.multi ? ['arrow-up', 'arrow-down'].map((key, n) => `<button type="button" class="square" data-move="${n ? 1 : -1}" aria-label="Move ${n ? 'down' : 'up'}" ${state.files[i + (n ? 1 : -1)] ? '' : 'disabled'}>${icon(key, 17)}</button>`).join('') : ''}
    <button type="button" class="square" aria-label="Remove file" data-move="0">${icon('x', 17)}</button></div></div>`
    )
    .join('')}</div>
    <div class="row">${button('add', t.multi ? 'plus' : 'replace', t.multi ? 'Add files' : 'Replace file', 'subtle')}
    ${t.id === 'scan' ? button('camera', 'camera', 'Camera', 'subtle') : ''}</div>`;
  $('#add', host).onclick = () => chooseFiles(t.accept, t.multi, add);
  if ($('#camera', host)) $('#camera', host).onclick = () => chooseFiles('image/*', false, add, true);
  host.onclick = (e) => {
    const move = e.target.closest('[data-move]');
    if (!move || state.busy) return;
    const index = +move.closest('[data-i]').dataset.i,
      delta = +move.dataset.move;
    const [file] = state.files.splice(index, 1);
    if (delta) state.files.splice(index + delta, 0, file);
    state.output = null;
    rerender();
  };
}
export function showOutput(host, out, go) {
  host.innerHTML = `<div class="done"><strong>${icon('circle-check')} Ready to download</strong>
    <div class="output-name">${esc(out.name)} · ${esc(out.displaySize || sizeOf(out.blob.size))}</div>
    ${out.message ? '<p>' + esc(out.message) + '</p>' : ''}
    <div class="row">${button('save-output', 'download', 'Download', 'primary')}
    ${out.blob.type === 'application/pdf' ? button('reuse', 'arrow-right', out.name.endsWith('-protected.pdf') ? 'Open in Unlock PDF' : 'Use in Studio') : ''}</div>
    ${out.text ? '<details open><summary>Text preview</summary><pre dir="auto">' + esc(out.text.slice(0, 15000)) + (out.text.length > 15000 ? '\n…' : '') + '</pre></details>' : ''}</div>`;
  $('#save-output', host).onclick = () => download(out);
  if ($('#reuse', host))
    $('#reuse', host).onclick = () => {
      state.files = [outputFile(out)];
      state.output = null;
      go(out.name.endsWith('-protected.pdf') ? 'unlock' : 'studio');
    };
}
export async function execute(action, go, signal) {
  if (state.busy) return;
  const host = $('#result'),
    controls = $('#operations'),
    job = new AbortController();
  const cancel = () => job.abort();
  signal.addEventListener('abort', cancel, { once: true });
  state.busy = true;
  state.output = null;
  controls.inert = true;
  host.innerHTML = `<div class="progress"><span role="status">Starting…</span><progress max="1"></progress>${button('cancel', 'x', 'Cancel', 'subtle')}</div>`;
  const label = $('[role=status]', host),
    bar = $('progress', host);
  $('#cancel', host).onclick = cancel;
  const report = (message, fraction = 0) => {
    job.signal.throwIfAborted();
    label.textContent = message;
    bar.value = Math.max(0, Math.min(1, fraction));
  };
  try {
    checkFiles(state.files);
    await tick();
    const stopped = new Promise((_, reject) =>
      job.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), {
        once: true,
      })
    );
    job.signal.throwIfAborted();
    const out = await Promise.race([action(report, job.signal), stopped]);
    job.signal.throwIfAborted();
    requireThat(out?.blob?.size, 'The tool produced an empty file.');
    state.output = out;
    showOutput(host, out, go);
    out.review?.(host);
  } catch (e) {
    host.innerHTML =
      '<div class="warning" role="alert">' +
      esc(e.name === 'AbortError' ? 'Processing cancelled.' : errorText(e)) +
      '</div>';
  } finally {
    state.busy = false;
    controls.inert = false;
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted) host.scrollIntoView({ block: 'nearest' });
  }
}
