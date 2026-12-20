import {
  $,
  $$,
  esc,
  clamp,
  checkFiles,
  newPdf,
  mobile,
  requireThat,
  parseRanges,
  LIMIT,
  errorText,
  download,
} from '../core.js';
import { icon } from '../icons.js';
import { state, chooseFiles, isPdf, notice, execute } from '../ui.js';
import { Preview, loadPreviewStyles } from './preview.js';

const labels = {
  merge: ['Merge files', 'Merge Now', 'merge'],
  organize: ['Organize pages', 'Save PDF', 'download'],
  split: ['Split pages', 'Split PDF', 'scissors'],
  rotate: ['Rotate pages', 'Save PDF', 'download'],
  browse: ['Page previews', 'Open page', 'arrow-right'],
};
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const button = (id, symbol, title, caption = '', cls = '') =>
  `<button data-do="${id}" type="button" aria-label="${title}" title="${title}" class="${cls}">${symbol ? icon(symbol, 17) : ''}${caption ? `<span>${caption}</span>` : ''}</button>`;
const tools = [
  ['first', 'between-horizontal-end', 'Move to start'],
  ['up', 'arrow-up', 'Move up a row'],
  ['left', 'chevron-left', 'Move earlier'],
  ['right', 'chevron-right', 'Move later'],
  ['down', 'arrow-down', 'Move down a row'],
  ['last', 'between-horizontal-end', 'Move to end'],
];

function markup(mode) {
  const [title, action, symbol] = labels[mode];
  const merge = mode === 'merge',
    organize = mode === 'organize',
    split = mode === 'split',
    rotate = mode === 'rotate',
    reader = mode === 'browse';
  const sort = merge || organize;
  return `<section class="pv-board" aria-label="${title}" data-tool="${mode}" ${reader ? '' : 'id="operations"'}>
    <div class="pv-side">
      <div class="pv-file">${icon('file-text', 19)}<b></b></div>
      <button type="button" class="pv-screen" data-do="expand" title="Enlarge preview" aria-label="Enlarge preview">
        <span class="pv-sheet"></span><span class="pv-enlarge">${icon('maximize-2', 15)}</span>
      </button>
      <div class="pv-pager">${button('prev', 'chevron-left', 'Previous page')}<input type="number" aria-label="Preview page" min="1" value="1"><span></span>${button('next', 'chevron-right', 'Next page')}</div>
      ${reader ? '' : button('add', sort ? 'plus' : 'replace', sort ? 'Add PDF' : 'Replace PDF', sort ? 'Add PDF' : 'Replace PDF', 'pv-add')}
    </div>
    <div class="pv-head">
      <div><h2>${title}</h2><span class="pv-info"></span></div>
      <div class="pv-exports">
        ${reader ? button('close', 'x', 'Close previews', 'Close') : button('clear', 'x', 'Clear all', 'Clear all', 'pv-clear')}
        ${sort ? button('delete', 'trash-2', 'Delete selected', 'Delete', 'pv-delete') : ''}
        ${button('save', symbol, action, action, 'pv-primary')}
      </div>
    </div>
    <div class="pv-actions">
      ${
        organize
          ? `<div class="pv-docs">
        ${button('openTabs', 'plus', 'Open PDFs in separate tabs', 'Open tabs')}
        <div class="pv-tabs" role="group" aria-label="Open documents"></div>
        ${button('closeTab', 'x', 'Close current tab')}
      </div>
      <div class="pv-transfer" role="group" aria-label="Manage selected pages">
        ${button('clip', 'copy', 'Copy selected pages (Ctrl+C)', 'Copy')}
        ${button('paste', '', 'Paste copied pages (Ctrl+V)', 'Paste')}
        ${button('replace', 'replace', 'Replace selected pages with copied pages', 'Replace')}
        ${button('blank', 'plus', 'Insert blank page', 'Blank page')}
        ${button('extract', 'download', 'Extract selected pages as PDF', 'Extract')}
        <select aria-label="Insert pasted or blank pages" class="pv-where"><option value="after">Insert after</option><option value="before">Insert before</option></select>
        <select aria-label="Blank page size" class="pv-size"><option value="match">Match page</option><option value="portrait">A4 portrait</option><option value="landscape">A4 landscape</option></select>
      </div>`
          : ''
      }

      ${
        sort || rotate
          ? `<div class="pv-bar">
        ${sort ? `<div class="pv-set">${tools.map((args) => button(...args)).join('')}</div><i></i>` : ''}
        <div class="pv-set">
          ${button('ccw', 'rotate-ccw', 'Rotate left 90°', rotate ? 'Left 90°' : '')}
          ${rotate ? button('half', 'refresh-cw', 'Rotate 180°', '180°') : ''}
          ${button('cw', 'rotate-cw', 'Rotate right 90°', rotate ? 'Right 90°' : '')}
          ${organize ? button('copy', 'copy', 'Duplicate selected', 'Duplicate') : ''}
        </div><i></i>
        <div class="pv-set">${button('undo', 'undo-2', 'Undo')}${button('redo', 'redo-2', 'Redo')}</div>
        ${organize ? button('order', 'list-ordered', 'Custom page order', 'Order') : ''}
        ${sort ? button('all', 'list-checks', 'Select all', 'Select all', 'pv-all') : ''}
      </div>`
          : ''
      }
      ${organize ? `<div class="pv-order" hidden><div class="pv-line"><label>Page order<input aria-label="New page order" placeholder="3, 1, 2, 2"></label>${button('apply', 'check', 'Apply page order', 'Apply')}</div><small>Use the original page numbers across the PDFs you added. Repeat a number to duplicate it.</small></div>` : ''}
      ${
        rotate || split
          ? `<div class="pv-line">
        ${
          split
            ? `<label>Output<select aria-label="Split output">
          <option value="each">One PDF per page · ZIP</option>
          <option value="single">One PDF with selected pages</option>
          <option value="ranges">One PDF per group · ZIP</option>
        </select></label>`
            : ''
        }
        <label>Pages<input class="pv-range" type="text" placeholder="1, 3-5" aria-label="Pages or ranges" autocomplete="off"></label>
        ${button('all', 'list-checks', 'Select all', 'Select all', 'pv-all')}
      </div>`
          : ''
      }
      <div class="pv-note"><strong class="pv-selected"></strong><span role="status" aria-live="polite"></span></div>
    </div>
    <div class="pv-grid" aria-label="${merge ? 'PDF files' : 'Page thumbnails'}" role="group"></div>
    <dialog class="pv-zoom" aria-label="Enlarged preview">
      <div class="pv-zoom-bar">
        <b></b><div class="pv-set">${button('back', 'chevron-left', 'Previous preview')}${button('forward', 'chevron-right', 'Next preview')}</div>
        <div class="pv-set">${button('out', 'zoom-out', 'Zoom out')}${button('fit', '', 'Fit preview', '100%')}${button('in', 'zoom-in', 'Zoom in')}</div>${button('exit', 'x', 'Close enlarged preview')}
      </div>
      <div class="pv-full"></div>
    </dialog>
  </section>${reader ? '' : '<div id="result"></div>'}`;
}

// Each card has its own identity. Duplicates can be rotated independently.
// Source page numbers never change when a card moves.
function compress(numbers) {
  const ranges = [];
  for (let i = 0; i < numbers.length; i++) {
    const first = numbers[i];
    while (numbers[i + 1] === numbers[i] + 1) i++;
    ranges.push(first === numbers[i] ? String(first) : first + '-' + numbers[i]);
  }
  return ranges.join(', ');
}

export async function browse(stage, file, parent) {
  await loadPreviewStyles();
  if (parent.aborted || stage.closed) return;
  const popup = document.createElement('dialog');
  popup.className = 'pv-picker';
  popup.setAttribute('aria-label', 'Page previews');
  document.body.append(popup);
  const lifetime = new AbortController();
  function close() {
    lifetime.abort();
    popup.remove();
    parent.removeEventListener('abort', close);
  }
  parent.addEventListener('abort', close, { once: true });
  popup.addEventListener('close', close, { once: true });
  popup.showModal();
  try {
    await mountBoard({ root: popup, signal: lifetime.signal, file, stage }, 'browse');
  } catch (e) {
    close();
    throw e;
  }
}

export async function mountBoard({ root, file, signal, go, reload, stage }, mode, run) {
  await loadPreviewStyles();
  if (signal.aborted) return;
  const merge = mode === 'merge',
    organize = mode === 'organize',
    split = mode === 'split',
    rotate = mode === 'rotate',
    reader = mode === 'browse';
  const sort = merge || organize;
  root.innerHTML = markup(mode);
  const el = (s) => $(s, root),
    btn = (id) => el('[data-do="' + id + '"]');
  const board = el('.pv-board'),
    grid = el('.pv-grid'),
    range = el('.pv-range'),
    output = split ? el('select') : null,
    pager = el('.pv-pager input');
  const zoom = el('.pv-zoom'),
    screen = el('.pv-screen'),
    sheet = el('.pv-sheet');
  const info = el('.pv-info'),
    tip = el('.pv-note span'),
    status = el('.pv-selected');
  const preview = new Preview(root, signal);
  let undo = [],
    redo = [];
  let items = [],
    sources = [],
    nextId = 0,
    focus = null,
    selected = new Set(),
    page = 1,
    anchor = null;
  let busy = false,
    invalid = '',
    pageGroups = new Map(),
    zoomFactor = 1,
    drag;
  const tabs = [{ name: file?.name || 'Document' }],
    maxTabs = mobile ? 4 : 8;
  let tab = 0,
    clipboard = [];
  const id = () => ++nextId;
  const active = () => items.find((c) => c.id === focus);
  const position = () => items.findIndex((c) => c.id === focus);
  const numbered = () => items.filter((c) => selected.has(c.id));
  const ref = (card) => card.source.start + card.page;
  const allSelected = () => !!items.length && selected.size === items.length;
  const totalPages = () => (merge ? items.reduce((n, c) => n + c.source.count, 0) : items.length);
  const changed = () => items.some((c) => c.angle);
  const current = () => (merge ? page : position() + 1);
  const pageCount = () => (merge ? active()?.source.count || 0 : items.length);
  const hint = () => {
    if (reader) return 'Choose a thumbnail, then open the page.';
    if (merge) return 'Drag to reorder files. Rotation applies to every page in a selected file.';
    if (organize)
      return clipboard.length
        ? count(clipboard.length, 'page') +
            ' copied. Select a destination, then Paste or Replace. Save PDF exports this tab only.'
        : 'Drag to reorder. Open tabs for separate PDFs or Add PDF to append. Copy pages to paste or replace across tabs.';
    if (rotate) return 'Choose pages, then apply a turn. Unselected pages keep their orientation.';
    if (output.value === 'ranges')
      return 'Separate groups with commas. For example, 1-3, 4-6 makes two PDFs.';
    return 'Click a page to select it alone. Use checkboxes to add or remove pages.';
  };
  const cardName = (c) => (merge ? c.source.file.name : 'Page ' + c.page);
  function resetOutput() {
    if (reader) return;
    state.output = null;
    el('#result').replaceChildren();
  }
  function snapshot() {
    return { items, sources, focus, selected: [...selected], page };
  }
  function remember() {
    undo.push(snapshot());
    if (undo.length > 40) undo.shift();
    redo.length = 0;
    resetOutput();
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    const snap = from.pop();
    ({ items, sources, focus, page } = snap);
    selected = new Set(snap.selected);
    anchor = focus;
    resetOutput();
    syncRange();
    paint(true);
  }
  function reveal() {
    const node = grid.children[position()];
    if (!node) return;
    const r = node.getBoundingClientRect(),
      g = grid.getBoundingClientRect();
    if (r.top < g.top) grid.scrollTop += r.top - g.top - 12;
    else if (r.bottom > g.bottom) grid.scrollTop += r.bottom - g.bottom + 12;
  }
  function showPage() {
    const card = active();
    const n = current(),
      total = pageCount();
    el('.pv-file b').textContent = card?.source.file.name || 'No PDF selected';
    el('.pv-file b').title = card?.source.file.name || '';
    pager.value = n || '';
    pager.max = total;
    pager.disabled = !card || busy;
    el('.pv-pager span').textContent = '/ ' + total;
    for (const id of ['prev', 'back']) btn(id).disabled = busy || n <= 1;
    for (const id of ['next', 'forward']) btn(id).disabled = busy || n >= total;
    screen.disabled = !card || busy;
    if (card) {
      preview.show(merge ? { ...card, page } : card);
      el('.pv-zoom-bar b').textContent = card.source.file.name + ' · ' + n + ' / ' + total;
    } else {
      preview.current = null;
      sheet.textContent = 'Add a PDF to begin';
    }
  }

  function sync() {
    const first = items.findIndex((c) => selected.has(c.id));
    const last = items.findLastIndex((c) => selected.has(c.id));
    const none = !selected.size;
    const n = totalPages();
    info.textContent = merge
      ? count(items.length, 'file') + ' · ' + count(n, 'page')
      : organize
        ? count(n, 'page') + ' · ' + count(new Set(items.map((c) => c.source)).size, 'file')
        : count(n, 'page');
    status.textContent = reader ? 'Page ' + (position() + 1) : selected.size + ' selected';
    tip.textContent = invalid || hint();
    tip.classList.toggle('pv-error', !!invalid);
    if (!reader) {
      const all = btn('all'),
        caption = allSelected() ? 'Deselect all' : 'Select all';
      $('span', all).textContent = caption;
      all.title = caption;
      all.setAttribute('aria-label', caption);
      all.disabled = !items.length;
      if (!split) {
        btn('undo').disabled = !undo.length;
        btn('redo').disabled = !redo.length;
        for (const id of ['ccw', 'cw', 'half', 'copy', 'delete'])
          if (btn(id)) btn(id).disabled = none;
      }
      if (sort) {
        const anyBefore = first > 0 || items.slice(0, last).some((c) => !selected.has(c.id));
        const anyAfter = items.slice(first + 1).some((c) => !selected.has(c.id));
        for (const [id] of tools)
          btn(id).disabled =
            none || (['first', 'left', 'up'].includes(id) ? !anyBefore : !anyAfter);
      }
      if (organize) {
        btn('order').disabled = !items.length;
        btn('clip').disabled = btn('extract').disabled = none;
        btn('paste').disabled = !clipboard.length;
        btn('replace').disabled = none || !clipboard.length;
        btn('closeTab').disabled = tabs.length === 1;
        btn('openTabs').disabled = tabs.length >= maxTabs;
        $('span', btn('paste')).textContent = clipboard.length
          ? 'Paste (' + clipboard.length + ')'
          : 'Paste';
      }
    }
    btn('save').disabled =
      busy ||
      !items.length ||
      !!invalid ||
      (merge && items.length < 2) ||
      (split && none) ||
      (rotate && !changed());
    if (merge && items.length === 1) tip.textContent = 'Add another PDF to merge files.';
    if (split) {
      const label = output.value === 'single' ? 'Extract PDF' : 'Split PDF';
      $('span', btn('save')).textContent = label;
      btn('save').setAttribute('aria-label', label);
      btn('save').title = label;
    }
    Array.from(grid.children).forEach((node, k) => {
      const c = items[k];
      if (!c) return;
      const on = selected.has(c.id);
      node.classList.toggle('pv-active', c.id === focus);
      node.classList.toggle('pv-checked', on);
      $('.pv-card', node).setAttribute('aria-pressed', String(c.id === focus));
      const check = $('.pv-check', node);
      if (check) check.setAttribute('aria-pressed', String(on));
      const group = $('.pv-group', node);
      if (group) {
        const tags = pageGroups.get(c.page) || [];
        group.hidden = !tags.length;
        group.textContent = 'Group ' + tags.join(', ');
      }
    });
    showPage();
  }

  function paint(follow = false) {
    if (organize) {
      const strip = el('.pv-tabs');
      strip.innerHTML = tabs
        .map(
          (t, i) =>
            `<button type="button" data-tab="${i}" aria-pressed="${i === tab}" title="${esc(t.name)}"><span>${i + 1}. ${esc(t.name)}</span></button>`
        )
        .join('');
      const current = strip.children[tab];
      strip.scrollLeft = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
    }
    if (!reader) state.files = sources.map((s) => s.file);
    grid.innerHTML = items
      .map((card, i) => {
        const title = cardName(card),
          source = card.source;
        const sub = merge ? count(source.count, 'page') : organize ? source.file.name : '';
        return `<article class="pv-item" data-idx="${i}" data-id="${card.id}">
         <button type="button" class="pv-card" aria-label="${esc(title)} · Position ${i + 1}" title="${esc(source.file.name)} · ${merge ? count(source.count, 'page') : 'Page ' + card.page}">
           <span class="pv-thumb"><span class="pv-placeholder">${icon('file-text', 24)}</span><img alt="" draggable="false">
           ${card.angle ? `<span class="pv-angle">${icon('rotate-cw', 12)} ${card.angle}°</span>` : ''}
           ${split ? '<span class="pv-group" hidden></span>' : ''}</span>
           <span class="pv-caption"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
         </button>
         ${sort ? `<span class="pv-grip" title="Drag to move">${icon('grip-vertical', 14)}${i + 1}</span>` : ''}
         ${reader ? '' : `<button type="button" class="pv-check" aria-label="Select ${esc(title)}">${icon('check', 14)}</button>`}
      </article>`;
      })
      .join('');
    if (!items.length) grid.innerHTML = '<p>Choose Add PDF or undo the last deletion.</p>';
    preview.watch(items);
    if (organize) el('.pv-order input').value = items.map(ref).join(', ');
    sync();
    if (follow) reveal();
  }

  function markGroups() {
    pageGroups = new Map();
    if (!split || output.value !== 'ranges' || invalid || !range.value.trim()) return;
    range.value.split(',').forEach((part, i) => {
      for (const index of parseRanges(part, items.length)) {
        if (!pageGroups.has(index + 1)) pageGroups.set(index + 1, []);
        pageGroups.get(index + 1).push(i + 1);
      }
    });
  }
  function syncRange() {
    if (!range) return;
    range.value = compress(numbered().map((c) => c.page));
    invalid = '';
    range.removeAttribute('aria-invalid');
    markGroups();
  }
  function typeRange() {
    resetOutput();
    try {
      const val = range.value.trim();
      const indices = val ? parseRanges(val, items.length) : [];
      selected = new Set(indices.map((k) => items[k].id));
      invalid = '';
      range.removeAttribute('aria-invalid');
      if (indices.length) {
        focus = items[indices[0]].id;
        anchor = focus;
      }
    } catch (e) {
      invalid = errorText(e);
      selected.clear();
      range.setAttribute('aria-invalid', 'true');
    }
    markGroups();
    sync();
    reveal();
  }
  function choose(index, how = 'only') {
    const card = items[index];
    if (!card) return;
    if (card.id !== focus) page = 1;
    focus = card.id;
    if (how === 'extend' && anchor != null) {
      const start = Math.max(
        0,
        items.findIndex((c) => c.id === anchor)
      );
      selected = new Set(
        items.slice(Math.min(start, index), Math.max(start, index) + 1).map((c) => c.id)
      );
    } else if (how === 'toggle') {
      if (selected.has(focus)) selected.delete(focus);
      else selected.add(focus);
      anchor = focus;
    } else if (how !== 'preview') {
      selected = new Set([focus]);
      anchor = focus;
    }
    if (how !== 'preview') {
      if (split) resetOutput();
      syncRange();
    }
    sync();
  }
  function jump(n) {
    if (!items.length) return;
    n = clamp(Math.round(n) || 1, 1, pageCount());
    if (merge) {
      page = n;
      showPage();
    } else {
      choose(n - 1, split ? 'preview' : 'only');
      reveal();
    }
  }
  function toggleAll() {
    selected = allSelected() ? new Set() : new Set(items.map((c) => c.id));
    if (split) resetOutput();
    syncRange();
    sync();
  }
  function change(next, focusId = focus, ids = selected, nextSources = sources) {
    if (next.length > LIMIT.pages) {
      notice('This device supports up to ' + LIMIT.pages + ' items at once.');
      return;
    }
    remember();
    items = next;
    sources = nextSources;
    selected = ids;
    if (focusId !== focus) page = 1;
    anchor = focus = focusId;
    if (merge) sources = items.map((c) => c.source);
    paint(true);
  }
  function remove() {
    if (!selected.size) return;
    const remain = items.filter((c) => !selected.has(c.id));
    const first = items.findIndex((c) => selected.has(c.id));
    const next = remain[Math.min(first, remain.length - 1)]?.id;
    change(remain, next ?? null, next ? new Set([next]) : new Set());
    page = 1;
    showPage();
  }
  function turn(angle) {
    if (!selected.size) return;
    change(items.map((c) => (selected.has(c.id) ? { ...c, angle: (c.angle + angle) % 360 } : c)));
  }
  function duplicate() {
    if (!selected.size) return;
    const copies = numbered().map((c) => ({ ...c, id: id() }));
    const next = items.slice();
    next.splice(items.findLastIndex((c) => selected.has(c.id)) + 1, 0, ...copies);
    change(next, copies[0].id, new Set(copies.map((c) => c.id)));
  }
  function customOrder() {
    try {
      const max = sources.reduce((n, s) => n + s.count, 0);
      const list = parseRanges(el('.pv-order input').value, max);
      requireThat(list.length <= LIMIT.pages, 'Choose a shorter page order.');
      const byPage = new Map();
      for (const c of items) {
        if (!byPage.has(ref(c))) byPage.set(ref(c), []);
        byPage.get(ref(c)).push(c);
      }
      const next = list.map((k) => {
        const source = sources.find((s) => k >= s.start && k < s.start + s.count);
        const same = byPage.get(k + 1);
        const angle = same?.length > 1 ? same.shift().angle : same?.[0].angle || 0;
        return { id: id(), source, page: k - source.start + 1, angle };
      });
      change(next, next[0].id, new Set([next[0].id]));
      el('.pv-order').hidden = true;
    } catch (e) {
      notice(errorText(e));
    }
  }
  function columns() {
    const first = grid.firstElementChild;
    if (!first) return 1;
    return Math.max(
      1,
      Array.from(grid.children).filter((n) => n.offsetTop === first.offsetTop).length
    );
  }
  function move(action, target) {
    const picked = numbered(),
      rest = items.filter((c) => !selected.has(c.id));
    if (!rest.length || !picked.length) return;
    const first = items.indexOf(picked[0]),
      last = items.indexOf(picked.at(-1));
    const width = columns();
    const slots = {
      first: 0,
      last: rest.length,
      left: first - 1,
      right: last - picked.length + 2,
      up: first - width,
      down: last - picked.length + 1 + width,
    };
    const at = clamp(target ?? slots[action], 0, rest.length);
    rest.splice(at, 0, ...picked);
    if (rest.every((c, i) => items[i] === c)) return;
    change(rest, selected.has(focus) ? focus : picked[0].id);
  }
  function error(message) {
    if (signal.aborted) return;
    tip.textContent = message;
    tip.classList.add('pv-error');
    notice(message);
  }
  async function load(files, initial = false) {
    if (!files.length || signal.aborted || busy || (state.busy && !reader)) return;
    const append = sort && !initial;
    busy = true;
    board.inert = true;
    try {
      requireThat(files.every(isPdf), 'Choose PDF files.');
      requireThat(sort || files.length === 1, 'Choose one PDF.');
      let src = append ? [...sources] : [];
      if (organize) checkMemory(files);
      checkFiles([...src.map((s) => s.file), ...files]);
      let start = src.reduce((n, s) => n + s.count, 0);
      const additions = [];
      for (const [i, f] of files.entries()) {
        tip.textContent = 'Reading PDF ' + (i + 1) + ' of ' + files.length + '…';
        const source = { file: f, id: id(), start, borrowed: stage?.pdf };
        source.count = await preview.count(source);
        signal.throwIfAborted();
        requireThat(source.count > 0, 'This PDF has no pages.');
        start += source.count;
        if (!reader)
          requireThat(
            (merge ? src.length + 1 : start) <= LIMIT.pages,
            'This device supports up to ' + LIMIT.pages + ' pages per batch. Try fewer pages.'
          );
        src.push(source);
        const length = merge ? 1 : source.count;
        for (let p = 1; p <= length; p++) additions.push({ id: id(), source, page: p, angle: 0 });
      }
      if (organize)
        requireThat(
          (append ? items.length : 0) + additions.length <= LIMIT.pages,
          'Too many pages in this tab.'
        );
      if (append && (items.length || organize)) {
        // Keep file references bounded even after repeated removes and imports.
        const held = new Set([...src, ...undo.flatMap((entry) => entry.sources)]);
        const bytes = [...held].reduce((n, s) => n + s.file.size, 0);
        if (bytes > LIMIT.bytes) undo.length = 0;
        remember();
      } else undo.length = redo.length = 0;
      resetOutput();
      if (organize && !initial && !sources.length) tabs[tab].name = files[0].name;
      sources = src;
      items = append ? [...items, ...additions] : additions;
      focus = anchor = reader ? items[stage.index].id : additions[0].id;
      selected = new Set(split ? items.map((c) => c.id) : [focus]);
      page = 1;
      syncRange();
    } catch (e) {
      if (signal.aborted) return;
      busy = false;
      board.inert = false;
      if (!items.length && !reader) state.files = [];
      paint();
      error(errorText(e));
      return;
    } finally {
      busy = false;
      board.inert = false;
    }
    paint(true);
  }

  // Each tab owns its page order and histories. Shared files are read-only.
  function checkMemory(extra) {
    const held = new Set([...extra, ...clipboard.map((c) => c.source.file)]);
    for (const entry of [...tabs.filter((_, i) => i !== tab), { sources, undo, redo }]) {
      for (const version of [entry, ...entry.undo, ...entry.redo])
        for (const s of version.sources) held.add(s.file);
    }
    checkFiles([...held]);
  }
  function activate(i, closing = false) {
    if (busy || state.busy || drag || signal.aborted || (!closing && i === tab)) return;
    if (!closing) Object.assign(tabs[tab], snapshot(), { undo, redo });
    tab = i;
    const t = tabs[tab];
    ({ items, sources, focus, page, undo, redo } = t);
    selected = new Set(t.selected);
    anchor = focus;
    el('.pv-order').hidden = true;
    resetOutput();
    paint(true);
  }
  if (organize)
    el('.pv-tabs').onclick = (e) => {
      const target = e.target.closest('[data-tab]');
      if (target) activate(+target.dataset.tab);
    };
  async function openTabs(files) {
    if (!files.length || busy || state.busy || signal.aborted) return;
    busy = board.inert = true;
    try {
      requireThat(
        tabs.length + files.length <= maxTabs,
        'Open up to ' + maxTabs + ' tabs on this device.'
      );
      requireThat(files.every(isPdf), 'Choose PDF files.');
      checkMemory(files);
      const pending = [];
      for (const f of files) {
        const source = { file: f, id: id(), start: 0 };
        tip.textContent = 'Opening ' + f.name + '…';
        source.count = await preview.count(source);
        signal.throwIfAborted();
        requireThat(
          source.count > 0 && source.count <= LIMIT.pages,
          'Choose a PDF with 1–' + LIMIT.pages + ' pages.'
        );
        const cards = Array.from({ length: source.count }, (_, i) => ({
          id: id(),
          source,
          page: i + 1,
          angle: 0,
        }));
        pending.push({
          name: f.name,
          items: cards,
          sources: [source],
          focus: cards[0].id,
          selected: [cards[0].id],
          page: 1,
          undo: [],
          redo: [],
        });
      }
      const first = tabs.length;
      tabs.push(...pending);
      busy = false;
      activate(first);
    } catch (e) {
      error(errorText(e));
    } finally {
      busy = board.inert = false;
    }
  }
  function closeTab() {
    if (tabs.length < 2 || drag || state.busy) return;
    if (!confirm('Close ' + tabs[tab].name + '? Any unsaved changes in this tab will be lost.'))
      return;
    tabs.splice(tab, 1);
    activate(Math.min(tab, tabs.length - 1), true);
  }
  function copyPages() {
    if (!selected.size) return;
    clipboard = numbered();
    sync();
    notice(count(clipboard.length, 'page') + ' copied');
  }
  function insert(cards, replace = false) {
    if (!cards.length || (replace && !selected.size)) return;
    const next = replace ? items.filter((c) => !selected.has(c.id)) : items.slice();
    if (next.length + cards.length > LIMIT.pages)
      return notice('Page limit reached. Extract a smaller document.');
    const src = sources.slice();
    let start = src.reduce((n, s) => n + s.count, 0);
    // Rebase source numbers for the destination's custom Order field.
    const copies = cards.map((c) => {
      let source = src.find((s) => s.file === c.source.file);
      if (!source) {
        source = { ...c.source, start };
        start += source.count;
        src.push(source);
      }
      return { ...c, source, id: id() };
    });
    const first = items.findIndex((c) => selected.has(c.id));
    const last = items.findLastIndex((c) => selected.has(c.id));
    const before = el('.pv-where').value === 'before';
    if (replace && last - first + 1 !== selected.size && copies.length !== selected.size) {
      return notice('Select consecutive pages or copy one replacement for each selected page.');
    }
    if (replace && copies.length === selected.size) {
      let k = 0;
      next.splice(0, next.length, ...items.map((c) => (selected.has(c.id) ? copies[k++] : c)));
    } else {
      const at = replace ? first : first < 0 ? items.length : before ? first : last + 1;
      next.splice(at, 0, ...copies);
    }
    change(next, copies[0].id, new Set(copies.map((c) => c.id)), src);
  }
  async function blankPage() {
    if (busy || state.busy) return;
    busy = board.inert = true;
    try {
      const size = el('.pv-size').value;
      const c = active();
      let dims = size === 'landscape' ? [841.89, 595.28] : [595.28, 841.89];
      if (size === 'match' && c) {
        dims = await preview.access(c.source, async (pdf) => {
          const p = await pdf.getPage(c.page);
          const v = p.getViewport({ scale: 1, rotation: (p.rotate + c.angle) % 360 });
          return [v.width, v.height];
        });
      }
      const doc = await newPdf();
      doc.addPage(dims);
      const file = new File([await doc.save()], 'Blank page.pdf', { type: 'application/pdf' });
      signal.throwIfAborted();
      checkMemory([file]);
      insert([{ source: { file, id: id(), count: 1 }, page: 1, angle: 0 }]);
    } catch (e) {
      error(errorText(e));
    } finally {
      busy = board.inert = false;
      sync();
    }
  }

  function save(extract = false) {
    if (btn('save').disabled) return;
    if (reader) {
      const index = position();
      root.close();
      stage.go(index);
      return;
    }
    const cards = extract ? numbered() : items.slice();
    if (!cards.length) return;
    const files = merge ? cards.map((c) => c.source.file) : sources.map((s) => s.file);
    const options = split ? { mode: output.value, pages: range.value.trim() } : {};
    execute(
      async (report, jobSignal) => {
        const out = await run({
          file: files[0],
          files,
          cards,
          options,
          extract,
          signal: jobSignal,
          report,
        });
        jobSignal.throwIfAborted();
        if (out?.blob?.size) download(out);
        return out;
      },
      go,
      signal
    );
  }

  function zoomTo(n) {
    zoomFactor = clamp(n, 1, 4);
    btn('out').disabled = zoomFactor <= 1;
    btn('in').disabled = zoomFactor >= 4;
    $('span', btn('fit')).textContent = Math.round(zoomFactor * 100) + '%';
    sheet.style.width = sheet.style.height = zoomFactor * 100 + '%';
  }
  function expand() {
    if (!active() || zoom.open) return;
    el('.pv-full').append(sheet);
    zoom.showModal();
    zoomTo(1);
    showPage();
  }
  zoom.onclose = () => {
    screen.prepend(sheet);
    sheet.style.width = sheet.style.height = '';
    if (!signal.aborted) showPage();
  };
  signal.addEventListener(
    'abort',
    () => {
      if (zoom.open) zoom.close();
    },
    { once: true }
  );
  const actions = {
    openTabs: () => chooseFiles('.pdf', true, openTabs),
    closeTab,
    clip: copyPages,
    paste: () => insert(clipboard),
    replace: () => insert(clipboard, true),
    blank: blankPage,
    extract: () => save(true),
    add: () => chooseFiles('.pdf', sort, (files) => load(files)),
    clear: () => {
      if (
        (!items.length && tabs.length === 1) ||
        confirm(
          'Clear all open tabs, the current selection and all changes? Your original PDFs are kept.'
        )
      ) {
        state.files = [];
        state.output = null;
        reload();
      }
    },
    close: () => root.close(),
    save,
    delete: remove,
    copy: duplicate,
    all: toggleAll,
    prev: () => jump(current() - 1),
    next: () => jump(current() + 1),
    back: () => jump(current() - 1),
    forward: () => jump(current() + 1),
    undo: () => restore(undo, redo),
    redo: () => restore(redo, undo),
    order: () => {
      const row = el('.pv-order');
      row.hidden = !row.hidden;
      if (!row.hidden) $('input', row).focus();
    },
    apply: customOrder,
    cw: () => turn(90),
    ccw: () => turn(270),
    half: () => turn(180),
    expand,
    exit: () => zoom.close(),
    in: () => zoomTo(zoomFactor + 0.5),
    out: () => zoomTo(zoomFactor - 0.5),
    fit: () => zoomTo(1),
  };
  for (const b of $$('[data-do]', root))
    b.onclick = () => {
      if (busy || signal.aborted || (state.busy && !reader)) return;
      const action = b.dataset.do;
      if (actions[action]) actions[action]();
      else move(action);
    };
  if (!reader) state.drop = (files) => load(files);
  if (range) range.oninput = typeRange;
  if (output)
    output.onchange = () => {
      resetOutput();
      markGroups();
      sync();
    };
  pager.onchange = () => jump(+pager.value);
  pager.onkeydown = (e) => {
    if (e.key === 'Enter') pager.blur();
  };
  if (organize)
    el('.pv-order input').onkeydown = (e) => {
      if (e.key === 'Enter') customOrder();
    };
  grid.onclick = (e) => {
    const node = e.target.closest('.pv-item');
    if (!node || busy || drag?.moving) return;
    choose(
      +node.dataset.idx,
      e.shiftKey
        ? 'extend'
        : e.ctrlKey || e.metaKey || e.target.closest('.pv-check')
          ? 'toggle'
          : 'only'
    );
  };
  grid.ondblclick = (e) => {
    if (!e.target.closest('.pv-card')) return;
    if (reader) save();
    else expand();
  };

  // Use a dedicated touch handle so vertical scrolling remains available.
  // Only commit the new order on pointerup. A cancelled gesture is harmless.
  if (sort) {
    grid.onpointerdown = (e) => {
      const node = e.target.closest('.pv-item');
      if (!node || e.target.closest('.pv-check') || e.button !== 0 || !e.isPrimary || busy || drag)
        return;
      if (e.pointerType === 'touch' && !e.target.closest('.pv-grip')) return;
      drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, node, moving: false };
    };
    grid.onpointermove = (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      if (!drag.moving) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        drag.moving = true;
        grid.setPointerCapture(e.pointerId);
        const k = +drag.node.dataset.idx;
        if (!selected.has(items[k].id)) choose(k);
        grid.classList.add('pv-moving');
      }
      drag.target?.classList.remove('pv-target');
      const box = grid.getBoundingClientRect();
      if (e.clientY < box.top + 32) grid.scrollTop -= 18;
      if (e.clientY > box.bottom - 32) grid.scrollTop += 18;
      const node = document.elementFromPoint(e.clientX, e.clientY)?.closest('.pv-item');
      drag.target = node && grid.contains(node) && !selected.has(+node.dataset.id) ? node : null;
      drag.target?.classList.add('pv-target');
    };
    function end(e) {
      // On touchscreens the handle starts with implicit capture. Its loss
      // bubbles when capture transfers to the grid during the first move.
      if (e.type === 'lostpointercapture' && e.target !== grid) return;
      if (!drag || e.pointerId !== drag.pointer) return;
      const { target, node, moving } = drag;
      drag = null;
      grid.classList.remove('pv-moving');
      target?.classList.remove('pv-target');
      if (grid.hasPointerCapture(e.pointerId)) grid.releasePointerCapture(e.pointerId);
      if (!moving || e.type !== 'pointerup' || !target) return;
      const drop = +target.dataset.idx;
      const before = items.slice(0, drop).filter((c) => !selected.has(c.id)).length;
      move(null, before + (+node.dataset.idx < drop ? 1 : 0));
    }
    grid.onpointerup = grid.onpointercancel = grid.onlostpointercapture = end;
    grid.onpointerleave = (e) => {
      if (!drag?.moving) end(e);
    };
    grid.ondragstart = (e) => e.preventDefault();
  }

  document.addEventListener(
    'keydown',
    (e) => {
      if (
        signal.aborted ||
        busy ||
        drag ||
        state.busy ||
        e.target.matches('input,select,textarea,[contenteditable]')
      )
        return;
      if (document.querySelector('dialog[open]') && !root.contains(e.target)) return;
      const key = e.key.toLowerCase(),
        control = e.ctrlKey || e.metaKey;
      if (zoom.open) {
        if (key === 'arrowleft') jump(current() - 1);
        else if (key === 'arrowright') jump(current() + 1);
        else return;
      } else if (
        organize &&
        control &&
        key === 'c' &&
        selected.size &&
        !window.getSelection()?.toString()
      )
        copyPages();
      else if (organize && control && key === 'v' && clipboard.length) insert(clipboard);
      else if (!reader && control && key === 'a') {
        if (!allSelected()) toggleAll();
      } else if (!reader && !split && control && key === 'z') {
        if (e.shiftKey) restore(redo, undo);
        else restore(undo, redo);
      } else if (!reader && !split && control && key === 'y') restore(redo, undo);
      else if (sort && key === 'delete' && root.contains(e.target)) remove();
      else if (grid.contains(e.target) && key.startsWith('arrow')) {
        const direction = key.substring(5);
        if (e.altKey && sort) move(direction);
        else {
          const line = columns();
          const k = clamp(
            position() + ({ left: -1, right: 1, up: -line, down: line }[direction] || 0),
            0,
            items.length - 1
          );
          choose(k, e.shiftKey ? 'extend' : split ? 'preview' : 'only');
          reveal();
        }
        grid.children[position()]?.querySelector('.pv-card')?.focus({ preventScroll: true });
      } else return;
      e.preventDefault();
    },
    { signal }
  );
  await load(reader ? [file] : state.files.slice(), true);
  if (!signal.aborted && !reader && (innerHeight < 880 || innerWidth < 810) && items.length)
    board.scrollIntoView({ block: 'start' });
}
