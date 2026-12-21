import { ml, title, category } from './dashboard.js';
import { $, $$, esc, errorText, primePreview } from './core.js';
import { icon } from './icons.js';
import { tools, categories, byId, loadTool } from './catalog.js';
import { controls, values, valid } from './fields.js';
import { Stage } from './stage.js';
import {
  state,
  acceptBatch,
  compatible,
  dropzone,
  listFiles,
  button,
  toolIcon,
  notice,
  execute,
} from './ui.js';

const studio = {
  id: 'studio',
  name: 'PDF Reader',
  symbol: 'panels-top-left',
  tone: 'purple',
  accept: '.pdf',
  description: 'Read, bookmark, annotate and print PDFs on this device.',
};
function chooser(id) {
  return `<select aria-label="Switch tool" id="tool-select"><option value="studio">PDF Reader</option>${categories
    .map(
      (c) =>
        `<optgroup label="${category(c)}">${tools
          .filter((t) => t.category === c)
          .map(
            (t) => `<option value="${t.id}" ${id === t.id ? 'selected' : ''}>${title(t)}</option>`
          )
          .join('')}</optgroup>`
    )
    .join('')}</select>`;
}
function shortCuts() {
  return `<h3>Choose a tool</h3><div class="shortcuts">${[
    'edit',
    'sign',
    'organize',
    'compress',
    'rotate',
    'merge',
    'page-numbers',
    'ocr',
    'protect',
    'pdf-to-word',
  ]
    .map((id) => {
      const t = byId(id);
      return `<a class="shortcut" href="#tool/${id}">${toolIcon(t, 19)}${title(t)}${icon('chevron-right', 15)}</a>`;
    })
    .join('')}</div><a href="#tools" class="more-link">All tools ${icon('arrow-right', 16)}</a>`;
}
function syncBrush(form, id) {
  const update = () => {
    const { mode } = values(form);
    const show = {
      text: ['text'],
      date: ['date'],
      name: ['typed'],
      size: ['text', 'typed', 'date'],
      weight: ['draw'],
      color: ['draw', 'text', 'date', 'typed'],
    };
    for (const [key, modes] of Object.entries(show)) {
      const input = $('[data-key="' + key + '"]', form);
      if (input) input.closest('label').hidden = !modes.includes(mode);
    }
  };
  if (id === 'sign') {
    form.addEventListener('change', update);
    update();
  }
}
export async function workspace({ main, id, signal, go, reload }) {
  const t = byId(id) || studio,
    viewer = t === studio;
  state.files = state.files
    .filter((f) => compatible(f, t.accept))
    .slice(0, t.multi ? undefined : 1);
  const head = `<a class="back" href="#tools">${icon('arrow-left', 16)} ${ml ? 'എല്ലാ ടൂളുകളും' : 'All tools'}</a>
    <div class="title-row"><div class="page-title">${toolIcon(t, 25)}<h1>${title(t)}</h1></div>${chooser(t.id)}</div>`;
  const files = state.files,
    file = files[0];
  const add = (batch) => {
    if (signal.aborted || state.busy) return;
    if (t.id === 'compare' && batch.length + files.length > 2) {
      notice('Compare accepts two files. Remove one to replace it.');
      return;
    }
    if (acceptBatch(batch, t.accept, t.multi, t.multi)) reload();
  };
  state.drop = add;
  // The picker only needs the catalog. Keep it interactive while the tool loads.
  main.innerHTML =
    head +
    (file
      ? `<div class="panel" role="status"><strong>${esc(file.name)}</strong><p>Opening ${files.length > 1 ? files.length + ' files' : 'file'} on this device…</p></div>`
      : `<p class="lead">${esc(t.description)}</p><div id="dropzone" class="dropzone"></div>`);
  $('#tool-select').onchange = (e) => go(e.target.value);
  if (!file) {
    dropzone(t, add);
    if (ml) {
      $('#dropzone h2').textContent = 'ഫയൽ ഇവിടെ ഇടുക';
      $('#select-file').lastChild.textContent = t.multi
        ? 'ഫയലുകൾ തിരഞ്ഞെടുക്കുക'
        : 'ഫയൽ തിരഞ്ഞെടുക്കുക';
      $('#dropzone small').lastChild.textContent = 'ഫയലുകൾ ഈ ഉപകരണത്തിൽ തന്നെ തുടരും';
    }
  }

  if (t.id === 'edit') {
    import('./editor/client.js').then(m => {
      if (!signal.aborted) m.primeEditor();
    }).catch(() => {});
  } else if (t.accept === '.pdf' && t.id !== 'unlock') {
    primePreview();
  }
  if (viewer) import('./reader.js').then(m => m.loadStyles()).catch(() => {});
  const pending = viewer ? {} : loadTool(t.id);
  // Overlap imports with file selection, reusing the browser's module registry.
  if (['merge', 'organize', 'rotate', 'split'].includes(t.id)) {
    import('./pages/board.js').catch(() => {});
    import('./pages/preview.js').then((m) => m.loadPreviewStyles()).catch(() => {});
  }
  const module = await pending;
  if (signal.aborted) return;
  const note = module.note || t.description;
  if (!file) {
    // Keep the original button (focus, pending chooser and drag target) intact.
    if (module.note && module.note !== t.description) {
      const help = document.createElement('p');
      help.className = 'note';
      help.textContent = module.note;
      $('#dropzone').after(help);
    }
    if (module.empty) module.empty({ main, signal, reload });
    return;
  }
  if (viewer) {
    const { reader } = await import('./reader.js');
    if (signal.aborted) return;
    main.innerHTML =
      head +
      '<div id="reader"></div><details class="panel"><summary>Choose a tool</summary>' +
      shortCuts() +
      '</details>';
    $('#tool-select').onchange = (e) => go(e.target.value);
    return reader({ root: $('#reader'), file, signal, add, reload });
  }
  if (module.mount) {
    main.innerHTML = head + '<div id="custom-tool"><p role="status">Preparing preview…</p></div>';
    $('#tool-select').onchange = (e) => go(e.target.value);
    return module.mount({ root: $('#custom-tool'), file, signal, add, go, reload });
  }
  const preview = t.accept === '.pdf' && id !== 'unlock';
  main.innerHTML =
    head +
    `<div id="operations" class="workspace ${preview ? '' : 'no-stage'}">
    <section class="panel file-panel"><div id="files"></div>
    ${preview ? '<div id="stage"></div>' : t.accept.startsWith('.jpg') ? '<img class="photo" alt="First image preview">' : '<div class="large-mark">' + toolIcon(t, 50) + '</div>'}</section>
    <section class="panel options">${`<h3>${ml ? 'ടൂൾ ക്രമീകരണം' : 'Tool settings'}</h3><p class="note">${esc(note)}</p>
      <div id="form">${controls(module.fields)}<div id="extra"></div></div>
      ${button('run', 'play', title(t), 'primary full')}`}
    </section></div><div id="result"></div>`;
  $('#tool-select').onchange = (e) => go(e.target.value);
  listFiles($('#files'), t, reload, add);
  const form = $('#form'),
    extra = $('#extra');
  let stage;
  if (preview) {
    stage = new Stage(
      $('#stage'),
      file,
      module.brush ? () => module.brush(values(form), form) : null,
      notice
    );
    signal.addEventListener('abort', () => stage.close(), { once: true });
    const picker = document.createElement('button');
    picker.type = 'button';
    picker.title = 'Browse page previews';
    picker.innerHTML = icon('layout-grid', 15) + ' Pages';
    picker.disabled = true;
    $('.stage-bar', stage.root).prepend(picker);
    stage.ready.then(() => {
      if (!signal.aborted) picker.disabled = !stage.pdf;
    });
    picker.onclick = async () => {
      if (stage.busy || !stage.pdf || signal.aborted) return;
      picker.disabled = true;
      try {
        const { browse } = await import('./pages/board.js');
        if (!signal.aborted) await browse(stage, file, signal);
      } catch (e) {
        if (!signal.aborted) notice(errorText(e));
      } finally {
        if (!signal.aborted) picker.disabled = false;
      }
    };
  } else if ($('.photo')) {
    const image = URL.createObjectURL(file);
    $('.photo').src = image;
    signal.addEventListener('abort', () => URL.revokeObjectURL(image), { once: true });
  }
  syncBrush(form, id);
  const run = $('#run');
  run.onclick = () => {
    if (!valid(form)) return;
    if (module.brush && (stage.busy || stage.failed)) {
      notice('Wait for a valid page preview.');
      return;
    }
    const options = values(form);
    const marks = stage?.marks.slice() || [];
    if (id === 'protect' || id === 'unlock')
      $$('input[type=password]', form).forEach((el) => (el.value = ''));
    execute(
      (report, signal) => module.run({ file, files, options, marks, report, signal }),
      go,
      signal
    );
  };
  if (module.setup) {
    run.disabled = id === 'forms' || id === 'metadata';
    try {
      await module.setup({ file, files, form, extra, stage, signal });
      run.disabled = false;
    } catch (e) {
      extra.textContent = errorText(e);
    }
  }
}
