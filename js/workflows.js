import { $, $$, esc, LOCAL, outputFile, requireThat, errorText } from './core.js';
import { icon } from './icons.js';
import { workflowIds, byId, loadTool } from './catalog.js';
import { controls, values } from './fields.js';
import { state, isPdf, chooseFiles, acceptBatch, fileInfo, button, notice, execute } from './ui.js';

const storageKey = 'workflows.v1';
const defaults = () => [
  { id: 'watermark', options: {} },
  { id: 'page-numbers', options: {} },
];
const safeSteps = (steps) =>
  steps.map(({ id, options }) => {
    const { password, confirm, ...publicOptions } = options;
    return { id, options: publicOptions };
  });
export function workflows({ main, signal, go }) {
  let steps = defaults(),
    saved = LOCAL.get(storageKey, []),
    sequence = 0;
  state.files = state.files.filter(isPdf).slice(0, 1);
  main.innerHTML = `<div class="route-intro"><h1>Workflows</h1><p>Run several steps on a PDF. Save the recipe on this device and use it again with another file.</p></div>
    <div id="operations" class="flow-grid">
    <section class="panel"><div class="spread"><h2>Build a workflow</h2>${button('new-flow', 'plus', 'New', 'subtle')}</div>
    <label class="field"><span>Workflow name</span><input id="flow-name" maxlength="80" placeholder="e.g. Review copy"></label>
    <div id="steps"></div>
    <div class="row add-step"><select id="next-step" aria-label="Tool to add">${workflowIds.map((id) => `<option value="${id}">${byId(id).name}</option>`).join('')}</select>
    ${button('append', 'plus', 'Add step')}</div>
    ${button('save-flow', 'save', 'Save workflow', 'full')}
    <p class="note">Step settings, including watermark text, are saved locally. Files and passwords are excluded. Use Protect PDF only at the end.</p>
    </section>
    <aside><div class="panel"><h2>Run on a PDF</h2><div id="flow-file"></div>
    ${button('load-file', 'folder-open', 'Choose PDF', 'full')}${button('run-flow', 'play', 'Run workflow', 'primary full')}</div>
    <div class="panel"><h2>Saved workflows</h2><div id="saved"></div></div></aside></div><div id="result"></div>`;
  const name = $('#flow-name'),
    host = $('#steps');
  const logFile = () =>
    ($('#flow-file').innerHTML = state.files[0]
      ? '<div class="file">' + fileInfo(state.files[0]) + '</div>'
      : '<p class="note">Choose a file or drop it here.</p>');
  logFile();
  state.drop = (files) => {
    if (acceptBatch(files, '.pdf', false)) {
      logFile();
      $('#result').replaceChildren();
    }
  };
  $('#load-file').onclick = () => chooseFiles('.pdf', false, state.drop);
  const capture = () => {
    if ($$('.step', host).length === steps.length)
      steps = steps.map((s, i) => ({ id: s.id, options: values($$('.step', host)[i]) }));
  };
  const draw = async () => {
    const seq = ++sequence;
    host.replaceChildren();
    try {
      const modules = await Promise.all(steps.map((s) => loadTool(s.id)));
      if (seq !== sequence || signal.aborted) return;
      host.innerHTML = steps
        .map((s, i) => {
          const mod = modules[i],
            fields = mod.fields?.filter((f) => s.id !== 'ocr' || f.key !== 'output');
          return `<details class="step" data-i="${i}" ${steps.length === 1 ? 'open' : ''}><summary>
          <span class="step-number">${i + 1}</span>${byId(s.id).name}${icon('chevron-down', 17)}</summary>
          <div class="step-fields">${controls(fields, s.options)}
          <div class="row">${['Move up', 'Move down', 'Remove'].map((label, k) => `<button type="button" data-index="${i}" data-offset="${[-1, 1, 0][k]}" ${k < 2 && !steps[i + [-1, 1][k]] ? 'disabled' : ''}>${icon(['arrow-up', 'arrow-down', 'trash-2'][k], 15)}${label}</button>`).join('')}</div>
          </div></details>`;
        })
        .join('');
    } catch (e) {
      host.textContent = errorText(e);
    }
  };
  host.onclick = (e) => {
    const btn = e.target.closest('[data-offset]');
    if (!btn) return;
    capture();
    const i = +btn.dataset.index,
      d = +btn.dataset.offset;
    const [s] = steps.splice(i, 1);
    if (d) steps.splice(i + d, 0, s);
    draw();
  };
  $('#append').onclick = () => {
    capture();
    steps.push({ id: $('#next-step').value, options: {} });
    draw().then(() => {
      const el = $$('.step', host).at(-1);
      if (el) el.open = true;
    });
  };
  $('#new-flow').onclick = () => {
    steps = [];
    name.value = '';
    draw();
    $('#result').replaceChildren();
  };
  const persist = () => {
    if (!LOCAL.set(storageKey, saved))
      notice('Browser storage unavailable. The workflow is only available in this tab.');
  };
  const drawSaved = () => {
    $('#saved').innerHTML = saved.length
      ? saved
          .map(
            (w, i) => `<div class="saved-row">
      <button type="button" data-load="${i}">${icon('workflow', 18)}${esc(w.name)}</button>
      <button class="square" type="button" data-delete="${i}" aria-label="Delete workflow">${icon('trash-2', 16)}</button></div>`
          )
          .join('')
      : '<p class="note">Saved recipes will appear here.</p>';
  };
  $('#saved').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-delete')) {
      if (!confirm('Delete this saved workflow?')) return;
      saved.splice(+b.dataset.delete, 1);
      persist();
      drawSaved();
    } else {
      const w = saved[+b.dataset.load];
      name.value = w.name;
      steps = structuredClone(w.steps);
      draw();
      $('#result').replaceChildren();
      notice('Workflow loaded.');
    }
  };
  function ready(run) {
    if (!steps.length || steps.length !== $$('.step', host).length) {
      notice('Add a step and wait for it to load.');
      return false;
    }
    if (steps.slice(0, -1).some((s) => s.id === 'protect')) {
      notice('Move Protect PDF to the end.');
      return false;
    }
    for (const el of $$('.step', host)) {
      const bad = $$('input,textarea,select', el).find(
        (f) => (run || f.type !== 'password') && !f.checkValidity()
      );
      if (bad) {
        el.open = true;
        bad.reportValidity();
        return false;
      }
    }
    capture();
    return true;
  }
  $('#save-flow').onclick = () => {
    if (!name.value.trim()) {
      notice('Name your workflow first.');
      name.focus();
      return;
    }
    if (!ready(false)) return;
    saved = saved.filter((w) => w.name !== name.value.trim());
    saved.push({ name: name.value.trim(), steps: safeSteps(steps) });
    drawSaved();
    notice('Workflow saved.');
    persist();
  };
  $('#run-flow').onclick = async () => {
    if (!ready(true)) return;
    const recipe = structuredClone(steps);
    steps = safeSteps(steps);
    $$('input[type=password]', host).forEach((f) => (f.value = ''));
    await execute(
      async (report, signal) => {
        let f = state.files[0],
          out;
        for (const [i, { id, options }] of recipe.entries()) {
          signal.throwIfAborted();
          const mod = await loadTool(id);
          const stepReport = (text, frac = 0) =>
            report(
              i + 1 + ' / ' + recipe.length + ' · ' + byId(id).name + ' · ' + text,
              (i + frac) / recipe.length
            );
          stepReport('Starting…');
          if (id === 'ocr') options.output = 'pdf';
          out = await mod.run({ file: f, files: [f], options, marks: [], signal, report: stepReport });
          requireThat(out.blob.type === 'application/pdf', 'This step must return a PDF.');
          f = outputFile(out);
        }
        return out;
      },
      go,
      signal
    );
  };
  draw();
  drawSaved();
}
