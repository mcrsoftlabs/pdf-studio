import {
  LOCAL,
  clamp,
  esc,
  errorText,
  viewPdf,
  render,
  release,
  mobile,
  LIMIT,
  url,
  parseRanges,
  requireThat,
} from './core.js';
import { icon } from './icons.js';
import { chooseFiles, state } from './ui.js';
import { exportNotes, printPages } from './reader-output.js';
let styles;
export function loadStyles() {
  if (!styles)
    styles = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url('css/reader.css');
      link.onload = resolve;
      link.onerror = () => {
        styles = null;
        link.remove();
        reject(Error('Reader styles unavailable. Reconnect and reload.'));
      };
      document.head.append(link);
    });
  return styles;
}
const btn = (key, label, symbol = '', compact = false) =>
  `<button type="button" data-r="${key}" title="${label}" aria-label="${label}">${symbol ? icon(symbol, 16) : ''}${compact ? '' : label}</button>`;
const help = {
  Read: 'Scroll to read. Use the star to bookmark the current page.',
  Highlight: 'Drag across a line to highlight it.',
  Underline: 'Drag a box around the text to underline.',
  StrikeOut: 'Drag a box around the text to strike through.',
  Note: 'Tap the page to add a sticky note.',
};
export async function reader({ root, file, signal, add, reload }) {
  await loadStyles();
  if (signal.aborted) return;
  root.innerHTML = `<div class="rd-line">${btn('open', 'Open', 'folder-open')}<strong title="${esc(file.name)}">${esc(file.name)}</strong>
 ${btn('save', 'Save PDF', 'download')}${btn('print', 'Print')}${btn('close', 'Close PDF', 'x', true)}</div>
 <div class="rd-line">${btn('pages', 'Pages', 'panels-top-left')}${btn('prev', 'Previous page', 'chevron-left', true)}
 <input aria-label="Page number" type="number" min="1" value="1"><span class="rd-total"></span>${btn('next', 'Next page', 'chevron-right', true)}
 ${btn('star', 'Bookmark page', 'star', true)}<i></i>
 <select aria-label="Reading layout"><option value="scroll">Continuous</option><option value="single">Single page</option><option value="pair">Two pages</option></select>
 ${btn('minus', 'Zoom out', 'zoom-out', true)}${btn('fit', 'Fit width')}${btn('plus', 'Zoom in', 'zoom-in', true)}
 ${btn('night', 'Night', 'moon')}${btn('full', 'Full screen', 'maximize-2')}${btn('books', 'Bookmarks')}${btn('notes', 'Comments')}</div>
 <div class="rd-line">${btn('Read', 'Read', 'hand')}${btn('Highlight', 'Highlight', 'highlighter')}${btn('Underline', 'Underline')}${btn('StrikeOut', 'Strikethrough')}${btn('Note', 'Sticky note')}
 <input type="color" value="#ffce21" aria-label="Markup color"><i></i>${btn('undo', 'Undo', 'undo-2', true)}${btn('redo', 'Redo', 'redo-2', true)}${btn('remember', 'Remember page')}</div>
 <div class="rd-body"><aside aria-label="Page thumbnails" hidden></aside><div class="rd-scroll" tabindex="0" aria-label="Document pages"><div class="rd-sheets"></div></div></div>
 <div class="rd-status" role="status">Opening document…</div><dialog></dialog>`;
  const q = (s) => root.querySelector(s),
    b = (k) => q('[data-r="' + k + '"]'),
    on = (k, f) => (b(k).onclick = f);
  const view = q('.rd-scroll'),
    sheets = q('.rd-sheets'),
    aside = q('aside'),
    status = q('.rd-status'),
    layout = q('select'),
    num = q('[type=number]'),
    color = q('[type=color]'),
    dialog = q('dialog');
  const say = (s) => (status.textContent = s);
  const pressed = (k, v) => b(k).setAttribute('aria-pressed', String(v));
  let marks = [],
    undo = [],
    redo = [],
    saved = marks,
    busy = false;
  const dirty = () => marks !== saved && (marks.length || saved.length);
  const leave = () =>
    !busy && (!dirty() || confirm('Discard unsaved annotations? Save PDF first to keep them.'));
  on('open', () =>
    chooseFiles('.pdf', false, (fs) => {
      if (leave()) add(fs);
    })
  );
  on('close', () => {
    if (leave()) {
      state.files = [];
      reload();
    }
  });
  state.drop = (fs) => {
    if (leave()) add(fs);
  };
  window.addEventListener(
    'beforeunload',
    (e) => {
      if (dirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    },
    { signal }
  );
  document.addEventListener(
    'click',
    (e) => {
      if (e.target.closest('a[href^="#"]') && !leave()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { capture: true, signal }
  );
  document.querySelector('#tool-select').addEventListener(
    'change',
    (e) => {
      if (!leave()) {
        e.target.value = 'studio';
        e.stopImmediatePropagation();
      }
    },
    { capture: true, signal }
  );
  for (const node of root.querySelectorAll('button,select,input'))
    if (![b('open'), b('close')].includes(node)) node.disabled = true;
  let pdf;
  try {
    pdf = await viewPdf(file);
    if (signal.aborted) {
      await pdf.destroy();
      return;
    }
    requireThat(
      pdf.numPages <= LIMIT.pages,
      'Too many pages for this device. Split the PDF first.'
    );
  } catch (e) {
    await pdf?.destroy();
    say(errorText(e));
    return;
  }
  for (const node of root.querySelectorAll('button,select,input')) node.disabled = false;
  const n = pdf.numPages;
  num.max = n;
  q('.rd-total').textContent = '/ ' + n;
  const fingerprint = pdf.fingerprints?.[0] || pdf.fingerprint;
  const key = 'reader.' + fingerprint + '.' + file.size;
  const pref = LOCAL.get(key, {});
  const books = new Set(pref.books || []);
  let remember = LOCAL.get('reader.resume', true),
    current = remember ? clamp((pref.page || 1) - 1, 0, n - 1) : 0;
  let zoom = 1,
    tool = 'Read',
    drag = null,
    side = mobile ? '' : 'pages',
    frame,
    resizeTimer,
    serial = 0;
  const shapes = new Map(),
    links = new Map(),
    notes = new Map();
  function persist() {
    if (!LOCAL.set(key, { page: remember ? current + 1 : 1, books: [...books] }))
      say('Browser storage unavailable. Reading position is temporary.');
  }
  function sync() {
    num.value = current + 1;
    b('prev').disabled = current === 0;
    b('next').disabled = current === n - 1;
    b('minus').disabled = zoom <= 0.5;
    b('plus').disabled = zoom >= 4;
    b('fit').textContent = zoom === 1 ? 'Fit width' : Math.round(zoom * 100) + '%';
    b('undo').disabled = !undo.length;
    b('redo').disabled = !redo.length;
    b('save').disabled = !marks.length;
    b('save').classList.toggle('primary', !!dirty());
    pressed('star', books.has(current));
    pressed('remember', remember);
    for (const k of ['pages', 'books', 'notes']) pressed(k, side === k);
    for (const k of Object.keys(help)) pressed(k, k === tool);
    const thumb = aside.querySelector('[data-i="' + current + '"]');
    aside.querySelector('.active')?.classList.remove('active');
    if (thumb) {
      thumb.classList.add('active');
      if (
        thumb.offsetTop < aside.scrollTop ||
        thumb.offsetTop + thumb.offsetHeight > aside.scrollTop + aside.clientHeight
      )
        aside.scrollTop = thumb.offsetTop - aside.clientHeight / 2 + 70;
    }
  }
  function modal(title, body, apply, caption = 'Apply') {
    dialog.innerHTML =
      '<h3>' +
      esc(title) +
      '</h3>' +
      body +
      '<div class="row"><button data-cancel>Cancel</button><button class="primary" data-ok>' +
      caption +
      '</button></div><small role="alert"></small>';
    q('[data-cancel]').onclick = () => dialog.close();
    q('[data-ok]').onclick = () => {
      try {
        apply();
        dialog.close();
      } catch (e) {
        q('small[role=alert]').textContent = errorText(e);
      }
    };
    dialog.showModal();
  }
  function sidePanel(mode) {
    side = mode;
    aside.hidden = !mode;
    aside.innerHTML = '';
    if (mode === 'pages') {
      aside.innerHTML = Array.from(
        { length: n },
        (_, i) =>
          `<button class="rd-thumb" data-i="${i}" title="Page ${i + 1}"><span></span>${i + 1}</button>`
      ).join('');
    } else if (mode === 'books') {
      aside.innerHTML =
        '<b>Bookmarks</b><p>Saved in this browser. Use ★ to toggle.</p>' +
        [...books]
          .sort((a, b) => a - b)
          .map((i) => `<button data-i="${i}">Page ${i + 1}</button>`)
          .join('');
    } else if (mode === 'notes') {
      aside.innerHTML = '<b>Comments</b><p>Tap a new note to edit it.</p>';
      const all = [...marks.filter((m) => m.kind === 'Note'), ...[...notes.values()].flat()];
      if (!all.length)
        aside.insertAdjacentHTML('beforeend', '<small>No notes on loaded pages.</small>');
      for (const m of all.sort((a, b) => a.i - b.i)) {
        const item = document.createElement('button');
        item.className = 'rd-comments';
        item.textContent = 'p. ' + (m.i + 1) + ' · ' + m.text;
        item.onclick = () => {
          goto(m.i);
          if (!m.existing) editNote(m);
          else showNote(m);
        };
        aside.append(item);
      }
    }
    sync();
    schedule();
  }
  aside.onclick = (e) => {
    const t = e.target.closest('[data-i]');
    if (t) {
      if (mobile) sidePanel('');
      goto(+t.dataset.i);
    }
  };
  for (const mode of ['pages', 'books', 'notes'])
    on(mode, () => sidePanel(side === mode ? '' : mode));
  function showNote(m) {
    modal(
      'Comment · Page ' + (m.i + 1),
      '<p class="rd-comments">' + esc(m.text) + '</p>',
      () => {},
      'OK'
    );
    q('[data-cancel]').hidden = true;
  }
  function editNote(m) {
    modal(
      'Sticky note · Page ' + (m.i + 1),
      '<textarea aria-label="Comment" rows="5" maxlength="4000" placeholder="Write a comment…"></textarea>',
      () => {
        const text = q('textarea').value.trim();
        requireThat(text, 'Enter a comment.');
        commit([...marks.filter((v) => v !== m), { ...m, text }]);
      },
      'Save note'
    );
    q('textarea').value = m.text || '';
    q('textarea').focus();
    if (marks.includes(m)) {
      const remove = document.createElement('button');
      remove.textContent = 'Delete';
      remove.onclick = () => {
        commit(marks.filter((v) => v !== m));
        dialog.close();
      };
      q('dialog .row').prepend(remove);
    }
  }
  function paint(i, preview) {
    const layer = sheets.children[i]?.querySelector('.rd-layer');
    if (!layer) return;
    layer.replaceChildren();
    for (const link of links.get(i) || []) {
      const el = document.createElement('button');
      el.className = 'of-link';
      el.type = 'button';
      const [x, y, r, t] = link.box;
      const v = shapes.get(i);
      el.style.left = (Math.min(x, r) / v.width) * 100 + '%';
      el.style.top = (Math.min(y, t) / v.height) * 100 + '%';
      el.style.width = (Math.abs(r - x) / v.width) * 100 + '%';
      el.style.height = (Math.abs(t - y) / v.height) * 100 + '%';
      el.title = 'Go to page ' + (link.dest + 1);
      el.setAttribute('aria-label', el.title);
      el.onclick = () => {
        if (tool === 'Read') goto(link.dest);
      };
      layer.append(el);
    }
    for (const m of [...(notes.get(i) || []), ...marks, ...(preview ? [preview] : [])]) {
      if (m.i !== i) continue;
      const note = m.kind === 'Note',
        el = document.createElement(note ? 'button' : 'span');
      const line = m.kind === 'Underline' || m.kind === 'StrikeOut';
      el.style.left = m.x * 100 + '%';
      el.style.top = (m.y + (line ? m.h * (m.kind === 'Underline' ? 0.91 : 0.5) : 0)) * 100 + '%';
      el.style.width = m.w * 100 + '%';
      el.style.height = line ? '2px' : m.h * 100 + '%';
      if (note) {
        el.textContent = '✎';
        el.title = m.text;
        el.setAttribute('aria-label', m.text);
        el.style.minWidth = el.style.minHeight = '18px';
        el.onclick = () => (m.existing ? showNote(m) : editNote(m));
      } else {
        el.style.background = m.hex;
        el.style.opacity = line ? 1 : 0.4;
      }
      layer.append(el);
    }
  }
  function changed() {
    for (const node of sheets.querySelectorAll('.rd-sheet canvas'))
      paint(+node.parentElement.dataset.i);
    if (side === 'notes') sidePanel('notes');
    sync();
    say(dirty() ? 'Unsaved annotations · Save PDF to keep a copy.' : help[tool]);
  }
  function commit(next) {
    undo.push(marks);
    if (undo.length > 80) undo.shift();
    redo = [];
    marks = next;
    changed();
  }
  function history(from, to) {
    if (from.length) {
      to.push(marks);
      marks = from.pop();
      changed();
    }
  }
  on('undo', () => history(undo, redo));
  on('redo', () => history(redo, undo));
  function setTool(k) {
    if (drag) {
      paint(drag.i);
      drag = null;
    }
    tool = k;
    root.classList.toggle('marking', k !== 'Read');
    say(help[k]);
    sync();
    if (mobile) sidePanel('');
  }
  for (const k of Object.keys(help)) on(k, () => setTool(k));
  function coords(e, layer) {
    const r = layer.getBoundingClientRect();
    return [
      clamp((e.clientX - r.left) / r.width, 0, 1),
      clamp((e.clientY - r.top) / r.height, 0, 1),
    ];
  }
  function mark(e) {
    const { layer, i, x, y, kind } = drag;
    const [a, b] = coords(e, layer);
    const v = shapes.get(i);
    const w = kind === 'Note' ? Math.min(0.2, 23 / v.width) : Math.abs(x - a);
    const h =
      kind === 'Note'
        ? Math.min(0.2, 23 / v.height)
        : Math.max(Math.abs(y - b), Math.min(0.04, 3 / v.height));
    const left = kind === 'Note' ? Math.min(x, 1 - w) : Math.min(x, a),
      top = Math.min(1 - h, kind === 'Note' ? y : Math.min(y, b));
    const points = [
      [left, top],
      [left + w, top],
      [left, top + h],
      [left + w, top + h],
    ].map(([u, t]) => v.convertToPdfPoint(u * v.width, t * v.height));
    const hex = color.value;
    return {
      i,
      kind,
      x: left,
      y: top,
      w,
      h,
      points,
      hex,
      color: hex
        .slice(1)
        .match(/../g)
        .map((c) => parseInt(c, 16) / 255),
    };
  }
  sheets.onpointerdown = (e) => {
    if (tool === 'Read' || drag || !e.isPrimary || e.button !== 0 || e.target.closest('button'))
      return;
    const layer = e.target.closest('.rd-layer');
    if (!layer) return;
    const i = +layer.parentNode.dataset.i;
    if (!shapes.has(i)) return;
    const [x, y] = coords(e, layer);
    drag = { id: e.pointerId, i, x, y, layer, kind: tool };
    layer.setPointerCapture(e.pointerId);
    e.preventDefault();
    current = i;
    sync();
    persist();
  };
  sheets.onpointermove = (e) => {
    if (drag?.id === e.pointerId && drag.kind !== 'Note') paint(drag.i, mark(e));
  };
  sheets.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    const m = mark(e);
    drag = null;
    paint(m.i);
    if (m.kind === 'Note') editNote(m);
    else if (m.w > 0.002) commit([...marks, m]);
  };
  sheets.onpointercancel = sheets.onlostpointercapture = (e) => {
    if (drag?.id === e.pointerId) {
      paint(drag.i);
      drag = null;
    }
  };
  // A single render queue limits memory even when scrolling through many pages.
  let running = false,
    again = false;
  const live = new Set();
  function schedule() {
    if (signal.aborted || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }
  function visible(parent, columns, margin) {
    const list = parent === view ? sheets.children : parent.children;
    const rows = Math.ceil(list.length / columns);
    const start = parent.scrollTop - margin,
      end = parent.scrollTop + parent.clientHeight + margin;
    let lo = 0,
      hi = rows;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid * columns].offsetTop < start) lo = mid + 1;
      else hi = mid;
    }
    const result = [];
    for (let j = Math.max(0, lo - 1) * columns; j < list.length && list[j].offsetTop < end; j++)
      result.push(list[j]);
    return result;
  }
  let targets = [],
    anchoredTop = null;
  function update() {
    if (signal.aborted) return;
    const pair = layout.value === 'pair';
    const nodes =
      layout.value === 'single' ? [sheets.children[current]] : visible(view, pair ? 2 : 1, 0);
    const y = view.scrollTop + Math.min(80, view.clientHeight * 0.18);
    // When the last spread is shorter than the scroll area, keep the page
    // chosen by number or thumbnail until the reader actually scrolls.
    if (anchoredTop !== view.scrollTop) anchoredTop = null;
    const atBottom =
      view.scrollTop > 0 && view.scrollTop + view.clientHeight >= view.scrollHeight - 1;
    const first =
      anchoredTop !== null
        ? sheets.children[current]
        : atBottom
          ? nodes.at(-1)
          : nodes.find((el) => el.offsetTop + el.offsetHeight > y) || nodes.at(-1);
    if (first && !drag && layout.value !== 'single') {
      const i = +first.dataset.i;
      if (i !== current && !(pair && Math.floor(i / 2) === Math.floor(current / 2))) {
        current = i;
        sync();
        persist();
      }
    }
    const thumbs = side === 'pages' ? visible(aside, 1, 100) : [];
    targets = [...nodes, ...thumbs];
    const keep = new Set(targets);
    for (const el of live)
      if (!keep.has(el)) {
        release(el.querySelector('canvas'));
        el.querySelector('.rd-layer')?.replaceChildren();
        live.delete(el);
      }
    pump();
  }
  async function pump() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        const el = targets.find((t) => !live.has(t) && t.isConnected);
        if (!el || signal.aborted) return;
        const i = +el.dataset.i,
          thumb = el.classList.contains('rd-thumb'),
          token = serial;
        try {
          const page = await pdf.getPage(i + 1);
          if (signal.aborted) return;
          const v = page.getViewport({ scale: 1 });
          if (!thumb && !shapes.has(i)) {
            shapes.set(i, v);
            const top = sheets.children[current].offsetTop;
            el.style.setProperty('--ratio', v.width / v.height);
            const pinned = anchoredTop === view.scrollTop;
            view.scrollTop += sheets.children[current].offsetTop - top;
            if (pinned) anchoredTop = view.scrollTop;
            schedule();
          }
          if (!thumb && !notes.has(i)) {
            const entries = [],
              internal = [];
            links.set(i, internal);
            for (const a of await page.getAnnotations()) {
              // Follow explicit local page references only. Never open URLs or execute actions.
              if (
                a.subtype === 'Link' &&
                Array.isArray(a.dest) &&
                a.rect &&
                internal.length < 200
              ) {
                try {
                  const ref = a.dest[0];
                  const dest = Number.isInteger(ref) ? ref : await pdf.getPageIndex(ref);
                  if (Number.isInteger(dest) && dest >= 0 && dest < n)
                    internal.push({ dest, box: v.convertToViewportRectangle(a.rect) });
                } catch {
                  /* Leave invalid destinations inert. */
                }
                continue;
              }
              const text = a.contentsObj?.str || a.contents;
              if (a.subtype !== 'Text' || !text || !a.rect) continue;
              const [x, y, u, t] = v.convertToViewportRectangle(a.rect);
              entries.push({
                i,
                kind: 'Note',
                text,
                existing: true,
                x: clamp(Math.min(x, u) / v.width, 0, 0.96),
                y: clamp(Math.min(y, t) / v.height, 0, 0.96),
                w: 23 / v.width,
                h: 23 / v.height,
              });
            }
            notes.set(i, entries);
            if (entries.length && side === 'notes') sidePanel('notes');
          }
          if (!targets.includes(el) || token !== serial) continue;
          const scale = thumb
            ? 190 / Math.max(v.width, v.height)
            : (el.clientWidth * Math.min(devicePixelRatio || 1, 2)) / v.width;
          const { canvas } = await render(
            page,
            scale,
            thumb ? 42000 : Math.floor(LIMIT.pixels / (layout.value === 'pair' ? 4 : 2))
          );
          if (signal.aborted || !targets.includes(el) || token !== serial || !el.isConnected) {
            release(canvas);
            continue;
          }
          canvas.setAttribute('aria-label', 'Page ' + (i + 1));
          if (thumb) el.firstElementChild.append(canvas);
          else {
            el.prepend(canvas);
            paint(i);
          }
          live.add(el);
          if (!busy) page.cleanup();
        } catch (e) {
          if (signal.aborted) return;
          live.add(el);
          say(errorText(e));
          el.dataset.label = 'Preview unavailable';
        }
        again = true;
      } while (again);
    } finally {
      running = false;
    }
  }
  function layoutPages() {
    serial++;
    const cols = layout.value === 'pair' ? 2 : 1;
    sheets.style.setProperty('--cols', cols);
    sheets.style.width = Math.round(Math.min(view.clientWidth, cols * 870) * zoom) + 'px';
    for (const el of sheets.children)
      el.hidden = layout.value === 'single' && +el.dataset.i !== current;
    for (const el of live)
      if (!el.classList.contains('rd-thumb')) {
        release(el.querySelector('canvas'));
        live.delete(el);
      }
    view.scrollTop = sheets.children[current].offsetTop;
    anchoredTop = view.scrollTop;
    view.scrollLeft = Math.max(0, (view.scrollWidth - view.clientWidth) / 2);
    sync();
    schedule();
  }
  function goto(i) {
    current = clamp(Math.round(i) || 0, 0, n - 1);
    if (layout.value === 'single') layoutPages();
    else view.scrollTop = sheets.children[current].offsetTop;
    anchoredTop = view.scrollTop;
    sync();
    persist();
    schedule();
  }
  num.onchange = () => goto(+num.value - 1);
  num.onkeydown = (e) => {
    if (e.key === 'Enter') num.blur();
  };
  on('prev', () => goto(current - 1));
  on('next', () => goto(current + 1));
  layout.onchange = layoutPages;
  for (const [k, d] of [
    ['minus', -0.25],
    ['plus', 0.25],
    ['fit', 0],
  ])
    on(k, () => {
      zoom = d ? clamp(zoom + d, 0.5, 4) : 1;
      layoutPages();
    });
  on('star', () => {
    if (books.has(current)) books.delete(current);
    else books.add(current);
    say(books.has(current) ? 'Bookmark saved in this browser.' : 'Bookmark removed.');
    persist();
    if (side === 'books') sidePanel('books');
    sync();
  });
  on('remember', () => {
    remember = !remember;
    LOCAL.set('reader.resume', remember);
    sync();
    say(
      remember
        ? 'This browser will remember the page number.'
        : 'Page recovery off. Position cleared for this PDF.'
    );
    persist();
  });
  on('night', () => pressed('night', root.classList.toggle('night')));
  on('full', async () => {
    if (document.fullscreenElement === root) await document.exitFullscreen();
    else if (!root.classList.contains('rd-wide') && root.requestFullscreen) {
      try {
        await root.requestFullscreen();
        return;
      } catch {}
      root.classList.add('rd-wide');
    } else root.classList.toggle('rd-wide');
    pressed('full', root.classList.contains('rd-wide'));
  });
  document.addEventListener(
    'fullscreenchange',
    () => pressed('full', document.fullscreenElement === root),
    { signal }
  );
  async function work(message, fn) {
    if (busy) return;
    busy = true;
    root.inert = true;
    say(message);
    try {
      await fn();
    } catch (e) {
      if (!signal.aborted) say(errorText(e));
    } finally {
      root.inert = false;
      busy = false;
      sync();
    }
  }
  on('save', () =>
    work('Saving a copy…', async () => {
      await exportNotes(file, marks, signal);
      saved = marks;
      say('Annotated copy downloaded. The original is unchanged.');
    })
  );
  function print() {
    modal(
      'Print PDF',
      '<label>Pages<input placeholder="All pages or 1-3, 5" aria-label="Print pages"></label><p>Prints rendered pages and markup. Sticky notes print as markers. Use smaller ranges on mobile.</p>',
      () => {
        const indices = parseRanges(q('dialog input').value, n);
        requireThat(indices.length <= LIMIT.pages, 'Select fewer pages.');
        work('Preparing print…', async () => {
          if (document.fullscreenElement === root) await document.exitFullscreen();
          root.classList.remove('rd-wide');
          await printPages(pdf, indices, marks, signal, say);
          say(help[tool]);
        });
      },
      'Print'
    );
  }
  on('print', print);
  window.addEventListener(
    'keydown',
    (e) => {
      if (busy || dialog.open || drag || e.target.matches('input,select,textarea')) return;
      const key = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && key === 'p') print();
      else if (ctrl && key === 's' && marks.length) b('save').click();
      else if (ctrl && key === 'z') b(e.shiftKey ? 'redo' : 'undo').click();
      else if (key === 'escape') {
        root.classList.remove('rd-wide');
        setTool('Read');
      } else if (key === 'arrowright') goto(current + 1);
      else if (key === 'arrowleft') goto(current - 1);
      else return;
      e.preventDefault();
    },
    { signal }
  );
  sheets.innerHTML = Array.from(
    { length: n },
    (_, i) =>
      `<div class="rd-sheet" data-i="${i}" data-label="Page ${i + 1}"><div class="rd-layer"></div></div>`
  ).join('');
  view.onscroll = aside.onscroll = schedule;
  let width = view.clientWidth;
  const observer = new ResizeObserver(() => {
    if (width === view.clientWidth) {
      schedule();
      return;
    }
    width = view.clientWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layoutPages, 100);
  });
  observer.observe(view);
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      clearTimeout(resizeTimer);
      cancelAnimationFrame(frame);
      for (const el of live) release(el.querySelector('canvas'));
      pdf.destroy().catch(() => {});
    },
    { once: true }
  );
  if (mobile) root.scrollIntoView({ block: 'start' });
  setTool('Read');
  sidePanel(side);
  layoutPages();
  if (current) say('Resumed on page ' + (current + 1) + '.');
}
