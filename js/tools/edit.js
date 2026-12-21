import { $, $$, clamp, mobile, sizeOf, errorText, download, release } from '../core.js';
import { state, chooseFiles, notice, showOutput } from '../ui.js';
import { loadStyles, connect } from '../editor/client.js';
import {
  fontInfo,
  styleOf,
  readSelection,
  replaceLabel,
  findOnPage,
  substitute,
  readImage,
  snap,
  paintGuides,
} from '../editor/advanced.js';
import { fontControls, prepareFont, warmFonts, restoreFonts } from '../editor/fonts.js';
import { markup } from '../editor/toolbar.js';

import {
  bounds,
  placed,
  shape,
  paint,
  hit,
  label,
  resize,
  inside,
  intersects,
  isLine,
  exportPdf,
} from '../editor/objects.js';

// A previously installed PWA can return an older toolbar while the new
// controller is taking over. Check before binding events or starting PDFium.
async function mountToolbar(root, file, signal) {
  const ready = () =>
    [
      '#ed-query',
      '#ed-replacement',
      '#ed-remove-bg',
      '#ed-threshold',
      '#ed-local-font',
      '#ed-align',
      '#ed-font-status',
      '#ed-image canvas',
      '#ed-guides',
      '#ed-italic',
      '[data-act=layers]',
      '[data-act=paragraph]',
      '#ed-fit',
      '[data-act="find"]',
      '[data-act="insert"]',
      '[data-act="cycle"]',
    ].every((s) => root.querySelector(s));
  root.innerHTML = markup(file);
  if (ready()) return;
  try {
    const fresh = await import('../editor/toolbar.js?retry=1');
    signal.throwIfAborted();
    root.innerHTML = fresh.markup(file);
    if (ready()) return;
  } catch (e) {
    if (signal.aborted) throw e;
  }
  throw new Error(
    'The editor update is incomplete. Reconnect and reload PDF Studio, then reopen the PDF. Your original file is unchanged.'
  );
}

export const note =
  'Edit selectable text, find and replace words, or insert images and seals. Scanned letters are part of the image. Work on a copy.';

const hints = {
  select: 'Move or resize added objects. Choose Edit Text to select PDF words.',
  original:
    'Tap a word or drag across words, then choose Edit selection. Choose View to stop editing.',
  ellipse: 'Drag to draw an ellipse. Hold Shift for a circle. Use the handles to resize it.',
  rectangle: 'Drag to draw a rectangle. Hold Shift for a square.',
  arrow: 'Drag from the tail to the arrowhead.',
  line: 'Drag between the two endpoints.',
  text: 'Tap the page where you want to place new text.',
  whiteout: 'Drag to cover an area in white. The original text remains searchable.',
  highlight: 'Drag a translucent color over part of the page.',
  pan: 'Scroll to read. Choose Edit Text to change existing words.',
};
const initial = { color: '#d0192b', weight: 2, transparent: true };
const plainText = { color: '#15171f', size: 14, face: 'Helvetica', bold: false, transparent: true };
const defaultStyle = { text: plainText, highlight: { color: '#ffdf1b' } };
const names = {
  image: 'Image',
  text: 'Text',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  arrow: 'Arrow',
  highlight: 'Highlight',
  whiteout: 'Whiteout',
};

import { adjustments } from '../editor/adjust.js';
import { workspaceTabs } from '../editor/tabs.js';
export { empty } from '../editor/tabs.js';
export const mount = (ctx) => workspaceTabs(ctx, mountOne);
async function mountOne({ root, file, signal, go, session }) {
  await loadStyles();
  if (signal.aborted) return;
  await mountToolbar(root, file, signal);
  if (signal.aborted) return;
  const el = (s) => $(s, root),
    act = (id) => el('[data-act="' + id + '"]');
  const paper = el('.ed-paper'),
    view = el('.ed-view'),
    base = el('.ed-base'),
    layer = el('.ed-layer'),
    frame = el('.ed-frame');
  const dialog = el('.ed-popup'),
    content = el('#ed-content'),
    help = el('#ed-help');
  const request = connect(signal);
  const prior = session.saved;
  const pages = new Map(prior?.pages),
    undo = prior?.undo?.slice() || [],
    redo = prior?.redo?.slice() || [];
  let index = 0,
    total = 0,
    geo,
    images = [],
    originalImage = null,
    words = [],
    unavailable = false,
    zoom = 1,
    scale = 1;
  let selected = -1,
    selectedWords = [],
    mode = 'pan',
    drag = null,
    highlight = null;
  let busy = true,
    serial = 0,
    current = 0,
    saved = 0,
    dialogTarget;
  const styles = { ...defaultStyle };
  const page = () => pages.get(index);
  const picked = () => page()?.objects[selected];
  const dirty = () => current !== saved;
  const okToClose = () => !session.unsaved() || confirm('Discard unsaved PDF edits?');
  const activeStyle = (kind) => styles[kind] || initial;
  const status = (s, warn = false) => {
    help.textContent = s;
    help.dataset.warning = String(warn);
  };
  const clearSelection = () => {
    originalImage = null;
    selected = -1;
    selectedWords = [];
    highlight = null;
  };
  function hint() {
    if (mode === 'photos') {
      if (originalImage)
        return 'Edit image or Replace image, then Apply to move or resize. Edits go above page content. Delete Selected removes this placement only. Use Redact PDF for privacy.';
      return images.length
        ? 'Tap an outlined picture or use Next image. A scan may be one full-page image.'
        : 'No separate images here. Grouped images and vector drawings cannot be selected. For added images use Select / Move.';
    }
    if (selectedWords.length)
      return 'Use Edit selection to replace the selection, or Delete Selected to remove it. Shift-click to select more.';
    if (picked()?.kind === 'image')
      return 'Drag to position. Corner handles keep proportions. Use the sides to stretch. Alt bypasses snapping.';
    if (picked())
      return picked().kind === 'whiteout'
        ? hints.whiteout
        : 'Drag to move. Pull a handle to resize. Press Delete to remove the selection.';
    if (mode === 'original' && !words.length) {
      if (unavailable)
        return 'This page is too dense for word selection. You can still add text and shapes.';
      if (page()?.deleted.length)
        return 'All selectable words on this page have been removed. Undo restores the last edit.';
      return 'No selectable text on this page. For a scan, Whiteout can cover pixels. Use Redact PDF for permanent removal.';
    }
    return hints[mode];
  }
  function sync() {
    if (signal.aborted) return;
    const obj = picked(),
      n = selectedWords.length;
    const type = obj?.kind || mode,
      style = obj || activeStyle(type);
    const available = !!geo && !busy;
    for (const b of $$('button', root)) b.disabled = !available;

    act('layers').disabled = !available || !page()?.objects.length;
    act('paragraph').hidden = !n;
    act('undo').disabled = !available || !undo.length;
    act('redo').disabled = !available || !redo.length;
    act('delete').disabled = !available || (!obj && !n && !originalImage);
    act('copy').disabled = !available || (!obj && !n);
    act('adjust').hidden = act('swap').hidden = !originalImage && obj?.kind !== 'image';
    act('cycle').hidden = mode !== 'photos' || !images.length;
    act('front').hidden = act('back').hidden = !obj || page().objects.length < 2;
    act('paste').disabled = !available || !clipboard;
    el('#ed-font-info').textContent = n
      ? fontInfo(selectedWords[0]) +
        (selectedWords.some((w) => fontInfo(w) !== fontInfo(selectedWords[0])) ? ' · Mixed' : '')
      : '';
    for (const input of $$('#ed-search input', root)) input.readOnly = busy;
    for (const input of $$('#ed-search input[type=checkbox]', root)) input.disabled = busy;
    act('change').hidden = !n && obj?.kind !== 'text';
    act('change').querySelector('span').textContent = n ? 'Edit selection' : 'Edit Text';
    act('change').setAttribute('aria-label', act('change').querySelector('span').textContent);
    act('prev').disabled = !available || index <= 0;
    act('next').disabled = !available || index + 1 >= total;
    act('minus').disabled = !available || zoom <= 0.5;
    act('plus').disabled = !available || zoom >= 4;
    act('fit').textContent = Math.round(zoom * 100) + '%';
    el('#ed-page').max = total;
    el('#ed-page').value = index + 1;
    el('#ed-total').textContent = '/ ' + total;
    el('#ed-state').textContent = dirty()
      ? 'Unsaved changes'
      : saved
        ? 'Saved copy'
        : sizeOf(file.size);
    const title = el('#ed-selection');
    title.textContent =
      mode === 'photos'
        ? originalImage
          ? 'Image ' +
            (images.findIndex((i) => i.id === originalImage.id) + 1) +
            ' / ' +
            images.length
          : images.length + ' images'
        : n
          ? n + (n === 1 ? ' word' : ' words')
          : obj
            ? names[type]
            : type === 'pan'
              ? 'Page preview'
              : type === 'original'
                ? 'Select existing text'
                : '';
    for (const b of $$('button[data-mode]', root))
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    paper.dataset.mode = mode;
    el('.ed-settings').dataset.kind = type;
    el('.ed-settings').classList.toggle('has-object', !!obj);
    for (const [key, value, show] of [
      [
        'color',
        style.color,
        ['text', 'rectangle', 'ellipse', 'line', 'arrow', 'highlight'].includes(type),
      ],
      ['width', style.weight, ['rectangle', 'ellipse', 'line', 'arrow'].includes(type)],
      ['size', style.size, type === 'text'],
      ['fill', style.transparent, ['rectangle', 'ellipse', 'text'].includes(type)],
    ]) {
      const input = el('#ed-' + key);
      input.closest('label').hidden = !show;
      if (show) {
        if (key === 'fill') input.checked = value;
        else input.value = value;
      }
    }
    for (const input of $$('.ed-controls input', root)) input.disabled = !available;
    el('.ed').setAttribute('aria-busy', String(busy));
    if (available) status(hint());
  }
  function box(c, o, fill, line) {
    const gap = 1 / scale;
    c.fillStyle = fill;
    c.fillRect(o.x - gap, o.y - gap, o.w + 2 * gap, o.h + 2 * gap);
    if (line) {
      c.strokeStyle = line;
      c.lineWidth = 1 / scale;
      c.strokeRect(o.x - gap, o.y - gap, o.w + 2 * gap, o.h + 2 * gap);
    }
  }
  function refresh() {
    if (!geo || signal.aborted) return;
    const c = layer.getContext('2d');
    c.setTransform(layer.width / geo.w, 0, 0, layer.height / geo.h, 0, 0);
    c.clearRect(0, 0, geo.w, geo.h);
    if (grid) guides(c);
    const move = drag?.action === 'move' || drag?.action === 'resize';
    page().objects.forEach((o, i) => paint(c, move && i === selected ? drag.preview : o));
    if (drag?.action === 'create' && drag.preview) paint(c, drag.preview);
    if (drag?.guides) paintGuides(c, geo, drag.guides, scale);
    if (mode === 'photos') {
      for (const o of images) box(c, o, 'transparent', '#258edb');
      if (originalImage) box(c, originalImage, '#6945ee33', '#693bed');
    }
    if (highlight) box(c, highlight, '#5472ff24', '#536ddeb0');
    for (const item of selectedWords) box(c, item, '#437bff52', '#2a64cfac');
    if (drag?.action === 'marquee' && drag.preview) box(c, drag.preview, '#4880ed20', '#3578ce');
    const o = move ? drag.preview : picked();
    frame.hidden = !o;
    if (o) {
      const min = mobile ? 36 : 28;
      const gapX = Math.max(isLine(o) ? 4 : 0, (min - o.w * scale) / 2);
      const gapY = Math.max(isLine(o) ? 4 : 0, (min - o.h * scale) / 2);
      frame.style.transform = 'rotate(' + (o.spin || 0) + 'deg)';
      frame.style.left = o.x * scale - gapX + 'px';
      frame.style.top = o.y * scale - gapY + 'px';
      frame.style.width = o.w * scale + 2 * gapX + 'px';
      frame.style.height = o.h * scale + 2 * gapY + 'px';
      frame.classList.toggle('ed-short', o.h * scale < 40);
      frame.classList.toggle('ed-narrow', o.w * scale < 40);
    }
  }

  function layout() {
    if (!geo || signal.aborted) return;
    const pad = parseFloat(getComputedStyle(el('.ed-pad')).paddingLeft);
    const fit = Math.max(1, view.clientWidth - 2 * pad) / geo.w;
    scale = Math.min(fit, Math.max(1.38, Math.min(2.5, 600 / geo.w))) * zoom;
    paper.style.width = geo.w * scale + 'px';
    paper.style.height = geo.h * scale + 'px';
    refresh();
  }
  const observer = new ResizeObserver(layout);
  observer.observe(view);
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      release(base);
      release(layer);
      clearImage();
      session.shared.clipboard = clipboard;
      hits = [];
      pages.clear();
      undo.length = redo.length = 0;
    },
    { once: true }
  );

  async function render(target, candidate, newZoom = zoom) {
    const result = await request('render', {
      index: target,
      deleted: candidate?.deleted || [],
      removedImages: candidate?.removedImages || [],
      scale: Math.min(4, (mobile ? 1.7 : 2.1) * newZoom),
    });
    signal.throwIfAborted();
    const switched = target !== index,
      ratio = newZoom / zoom;
    const centerX = view.scrollLeft + view.clientWidth / 2,
      centerY = view.scrollTop + view.clientHeight / 2;
    const oldLeft = paper.offsetLeft;
    const { width, height, pixels } = result;
    base.width = layer.width = width;
    base.height = layer.height = height;
    base
      .getContext('2d', { alpha: false })
      .putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    geo = result.geo;
    images = result.images || [];
    index = target;
    zoom = newZoom;
    const model = candidate || { objects: [], deleted: [], geo };
    pages.set(index, model);
    const removed = new Set(model.deleted);
    words = result.words.filter((w) => !removed.has(w.id));
    unavailable = !!result.tooDense;
    highlight = null;
    paper.hidden = false;
    if (switched) clearSelection();
    layout();
    if (switched) {
      view.scrollTo(0, 0);
    } else if (ratio !== 1) {
      view.scrollLeft = (centerX - oldLeft) * ratio + paper.offsetLeft - view.clientWidth / 2;
      view.scrollTop = centerY * ratio - view.clientHeight / 2;
    }
  }

  // Apply removals before committing a history entry. If a page cannot be
  // rewritten safely the prior preview, history and document remain available.
  async function run(message, work) {
    if (busy || signal.aborted) return;
    busy = true;
    sync();
    status(message);
    let error;
    try {
      await work();
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
      if (!signal.aborted) {
        refresh();
        sync();
        if (error) {
          status(error, true);
          notice(error);
        }
      }
    }
  }
  function navigate(target, newZoom = zoom) {
    if (!busy && target !== index && !searchBox.hidden) invalidate();
    if (drag || !geo || busy) return;
    const next = clamp(Math.round(target) || 0, 0, total - 1);
    if (next === index && zoom === newZoom) {
      sync();
      return;
    }
    run('Loading page…', () => render(next, pages.get(next), clamp(newZoom, 0.5, 4)));
  }
  function clearResult() {
    session.changed();
    invalidate();
    state.output = null;
    el('#result').replaceChildren();
  }
  function apply(next, focus = -1) {
    const before = page(),
      entry = { index, before, after: next, old: current, revision: ++serial };
    function commit() {
      pages.set(index, next);
      undo.push(entry);
      if (undo.length > 100) undo.shift();
      redo.length = 0;
      current = entry.revision;
      clearSelection();
      selected = focus;
      mode = 'select';
      paper.style.cursor = '';
      clearResult();
      sync();
      refresh();
    }
    if (before.deleted === next.deleted && before.removedImages === next.removedImages) commit();
    else
      run('Updating page…', async () => {
        await render(index, next);
        commit();
      });
  }
  function history(back) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    const entry = from.at(-1);
    if (!entry || drag || busy) return;
    const next = back ? entry.before : entry.after;
    const commit = () => {
      if (entry.batch) for (const b of entry.batch) pages.set(b.index, back ? b.before : b.after);
      pages.set(index, next);
      to.push(from.pop());
      current = back ? entry.old : entry.revision;
      mode = 'select';
      clearSelection();
      clearResult();
      sync();
      refresh();
    };
    if (
      entry.index === index &&
      page().deleted === next.deleted &&
      page().removedImages === next.removedImages
    )
      commit();
    else
      run('Restoring page…', async () => {
        await render(entry.index, next);
        commit();
      });
  }
  function updateObject(o) {
    const objects = page().objects.slice();
    const i = selected < 0 ? objects.length : selected;
    objects[i] = o;
    apply({ ...page(), objects }, i);
  }
  function replaceOriginal(replacement) {
    const p = page();
    apply(
      {
        ...p,
        removedImages: [...(p.removedImages || []), originalImage.id],
        objects: replacement ? [...p.objects, replacement] : p.objects,
      },
      replacement ? p.objects.length : -1
    );
  }
  function remove() {
    if (busy || drag) return;
    if (originalImage) return replaceOriginal(null);
    if (selectedWords.length) {
      apply({ ...page(), deleted: [...page().deleted, ...selectedWords.map((w) => w.id)] });
    } else if (picked()) {
      apply({ ...page(), objects: page().objects.filter((_, i) => i !== selected) });
    }
  }
  function save() {
    if (!geo || drag) return;
    run('Saving a PDF copy on this device…', async () => {
      const out = await exportPdf(file, pages, request, signal);
      signal.throwIfAborted();
      state.output = out;
      saved = current;
      showOutput(el('#result'), out, go);
      download(out);
      notice('Saved ' + out.name);
    });
  }

  function switchMode(value) {
    if (busy || drag || !geo) return;
    mode = value;
    clearSelection();
    paper.style.cursor = '';
    sync();
    refresh();
  }
  function changeStyle(key, value) {
    if (busy || drag || !geo) return;
    const obj = picked(),
      kind = obj?.kind || mode;
    styles[kind] = { ...activeStyle(kind), [key]: value };
    if (obj) {
      const next = { ...obj, [key]: value };
      updateObject(key === 'size' ? label(next, geo) : next);
    }
  }
  el('#ed-width').onchange = (e) => changeStyle('weight', clamp(+e.target.value || 2, 0.5, 32));
  el('#ed-color').onchange = (e) => changeStyle('color', e.target.value);
  el('#ed-size').onchange = (e) => changeStyle('size', clamp(+e.target.value || 14, 4, 240));
  el('#ed-fill').onchange = (e) => changeStyle('transparent', e.target.checked);

  await restoreFonts();
  if (signal.aborted) return;
  const showFont = fontControls(el, signal);
  const expand = el('#ed-expand');
  function fullDialog() {
    dialog.classList.remove('ed-inline');
    expand.hidden = true;
    for (const k of ['left', 'top', 'width']) dialog.style.removeProperty(k);
    for (const k of [
      'font-size',
      'line-height',
      'height',
      'color',
      'text-align',
      'text-decoration',
    ])
      content.style.removeProperty(k);
  }
  expand.onclick = () => {
    fullDialog();
    content.focus();
  };
  content.addEventListener('keydown', (e) => {
    if (!e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (!el('.ed-popup [type=submit]').disabled) el('form').requestSubmit();
    }
  });
  function textDialog(point, inline = false) {
    if (drag || busy || !geo) return;
    const original = selectedWords.length > 0,
      obj = picked();
    if (!point && !original && obj?.kind !== 'text') return;
    const first = selectedWords[0];
    const source = original ? styleOf(first) : obj || styles.text;
    const target = point || obj || first;
    dialogTarget = { x: target.x, y: target.y };
    if (original) dialogTarget.y = Math.max(0, first.y - 0.24 * source.size);
    el('#ed-title').textContent = original ? 'Replace PDF text' : obj ? 'Edit text' : 'Add text';
    content.value = original
      ? selectedWords
          .map((w, i) => (i && selectedWords[i - 1].line !== w.line ? '\n' : i ? ' ' : '') + w.text)
          .join('')
      : obj?.text || '';
    el('#ed-font').value = source.face;
    el('#ed-fontsize').value = source.size;
    el('#ed-bold').checked = source.bold;
    el('#ed-italic').checked = !!source.italic;
    el('#ed-align').value = source.align || 'left';
    el('#ed-leading').value = source.leading || 1.35;
    el('#ed-underline').checked = !!source.underline;
    el('#ed-wrap').checked = source.wrap ?? true;
    el('#ed-wrapwidth').value =
      (obj ? source.wrapWidth : 0) || Math.max(20, Math.floor(geo.w - dialogTarget.x - 12));
    el('#ed-join').checked = false;
    el('#ed-join').closest('label').hidden = !original || !content.value.includes('\n');
    if (original && content.value.includes('\n'))
      el('#ed-wrapwidth').value = Math.ceil(
        Math.max(...selectedWords.map((w) => w.x + w.w)) -
          Math.min(...selectedWords.map((w) => w.x)) +
          2
      );
    el('#ed-fit').checked = original && selectedWords.every((w) => w.line === first.line);
    el('#ed-fit').closest('label').hidden = !el('#ed-fit').checked;
    showFont(source, original ? 'Detected: ' + fontInfo(first) : '');
    el('#ed-ink').value = source.color;
    el('#ed-transparent').checked = source.transparent;
    el('#ed-dialog-hint').textContent = original
      ? 'The selected words will be removed. Move and resize the replacement to align it. The original font may differ.'
      : 'Use Enter for a new line. Drag the text after applying it to position it.';
    fullDialog();
    if (inline && !source.angle && innerWidth >= 600) {
      const rect = paper.getBoundingClientRect(),
        px = clamp(source.size * scale, 12, 58);
      const x = rect.left + dialogTarget.x * scale,
        y = rect.top + dialogTarget.y * scale;
      const width = Math.min(
        innerWidth - 16,
        Math.max(348, Math.min((geo.w - dialogTarget.x) * scale + 16, 720))
      );
      const height = clamp(
        (content.value.split('\n').length + 0.4) * px * (source.leading || 1.35) + 8,
        44,
        185
      );
      dialog.classList.add('ed-inline');
      expand.hidden = false;
      Object.assign(dialog.style, {
        left: clamp(x - 9, 8, innerWidth - width - 8) + 'px',
        top: clamp(y - 8, 8, innerHeight - height - 80) + 'px',
        width: width + 'px',
      });
      Object.assign(content.style, {
        fontSize: px + 'px',
        height: height + 'px',
        lineHeight: String(source.leading || 1.35),
        color: source.color,
        textAlign: source.align || 'left',
        textDecoration: source.underline ? 'underline' : 'none',
      });
    }
    dialog.showModal();
    content.focus();
    content.select();
  }
  el('#ed-popup-alpha').onchange = (e) => dialog.classList.toggle('see-through', e.target.checked);
  el('form').onsubmit = async (e) => {
    e.preventDefault();
    let text = content.value.replace(/\t/g, '    ').replace(/\r/g, '');
    if (el('#ed-join').checked) text = text.replace(/\s*\n\s*/g, ' ');
    if (!text.trim()) {
      content.focus();
      return;
    }
    const options = {
      face: el('#ed-font').value,
      size: clamp(+el('#ed-fontsize').value, 4, 240),
      bold: el('#ed-bold').checked,
      italic: el('#ed-italic').checked,
      align: el('#ed-align').value,
      leading: clamp(+el('#ed-leading').value, 1, 3),
      underline: el('#ed-underline').checked,
      wrap: el('#ed-wrap').checked,
      wrapWidth: clamp(+el('#ed-wrapwidth').value, 10, geo.w),
      color: el('#ed-ink').value,
      transparent: el('#ed-transparent').checked,
    };
    try {
      await prepareFont(options.face, options.bold, text);
    } catch (err) {
      el('#ed-font-status').textContent = err.message;
      return;
    }
    styles.text = options;
    if (signal.aborted || !dialog.open) return;
    const o = selectedWords.length
      ? replaceLabel(selectedWords, text, geo, options, el('#ed-fit').checked)
      : label(
          {
            ...options,
            ...dialogTarget,
            spin: picked()?.spin || 0,
            angle: picked()?.angle || 0,
            kind: 'text',
            text,
          },
          geo
        );
    dialog.close();
    if (selectedWords.length) {
      apply(
        {
          ...page(),
          objects: [...page().objects, o],
          deleted: [...page().deleted, ...selectedWords.map((w) => w.id)],
        },
        page().objects.length
      );
    } else updateObject(o);
  };
  let grid = false;
  act('grid').onclick = () => {
    grid = !grid;
    act('grid').setAttribute('aria-pressed', String(grid));
    refresh();
  };
  function guides(c) {
    c.save();
    c.beginPath();
    c.lineWidth = 0.45;
    c.strokeStyle = '#2179bc69';
    c.fillStyle = '#1264ab';
    c.font = '9px sans-serif';
    for (let x = 0; x < geo.w; x += 36) {
      c.moveTo(x, 0);
      c.lineTo(x, geo.h);
      if (x % 72 === 0) c.fillText(x + ' pt', x + 2, 10);
    }
    for (let y = 36; y < geo.h; y += 36) {
      c.moveTo(0, y);
      c.lineTo(geo.w, y);
      if (y % 72 === 0) c.fillText(y, 2, y - 2);
    }
    c.stroke();
    c.restore();
  }
  act('paragraph').onclick = () => {
    if (!selectedWords.length) return;
    textDialog();
    el('#ed-wrap').checked = true;
    el('#ed-join').checked = true;
    el('#ed-fit').checked = false;
    el('#ed-title').textContent = 'Reflow selected paragraph';
    el('#ed-wrapwidth').value = Math.ceil(
      Math.max(...selectedWords.map((w) => w.x + w.w)) -
        Math.min(...selectedWords.map((w) => w.x)) +
        2
    );
  };
  function panel(html) {
    const dlg = document.createElement('dialog');
    dlg.className = 'pro-layers';
    dlg.innerHTML = html;
    root.append(dlg);
    dlg.onclose = () => dlg.remove();
    dlg.showModal();
    return dlg;
  }
  act('layers').onclick = () => {
    const objects = page().objects.map((o) => ({ ...o }));
    const chosen = new Set(selected >= 0 ? [objects[selected]] : []);
    const dlg =
      panel(`<h2>Layers · Page ${index + 1}</h2><p>Added objects, front first. Select several to move together. Hiding excludes the object from export. Original deletions still apply.</p>
 <section></section>
 <div class="row"><button data-do="all">Select all</button><button data-do="visibility">Hide / show</button><button data-do="front">To front</button><button data-do="back">To back</button></div>
 <div class="row"><label>Move X (pt) <input type="number" value="0"></label><label>Y (pt) <input type="number" value="0"></label><label>Rotate by (°) <input type="number" step="any" value="0"></label></div>
 <div class="row"><button data-do="cancel">Cancel</button><button data-do="commit" class="primary">Apply layers</button></div>`);
    const list = dlg.querySelector('section');
    function draw() {
      list.replaceChildren();
      for (const o of [...objects].reverse()) {
        const row = document.createElement('label'),
          check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = chosen.has(o);
        check.onchange = () => (check.checked ? chosen.add(o) : chosen.delete(o));
        row.append(
          check,
          (o.hidden ? 'Hidden · ' : '') +
            (names[o.kind] || o.kind) +
            ' · ' +
            (o.text?.slice(0, 28) || '#' + (objects.indexOf(o) + 1)) +
            ' · ' +
            (o.spin || 0) +
            '°'
        );
        list.append(row);
      }
    }
    draw();
    dlg.onclick = (e) => {
      const action = e.target.dataset.do;
      if (!action) return;
      if (action === 'cancel') return dlg.close();
      if (action === 'all') {
        chosen.clear();
        objects.forEach((o) => chosen.add(o));
      }
      if (action === 'visibility') for (const o of chosen) o.hidden = !o.hidden;
      if (action === 'front' || action === 'back') {
        const group = objects.filter((o) => chosen.has(o)),
          others = objects.filter((o) => !chosen.has(o));
        objects.splice(
          0,
          objects.length,
          ...(action === 'front' ? [...others, ...group] : [...group, ...others])
        );
      }
      if (action === 'commit') {
        let [dx, dy, angle] = [...dlg.querySelectorAll('input[type=number]')].map(
          (el) => Number(el.value) || 0
        );
        if (chosen.size) {
          dx = clamp(
            dx,
            Math.min(0, Math.max(...Array.from(chosen, (o) => -o.x))),
            Math.max(0, Math.min(...Array.from(chosen, (o) => geo.w - o.x - o.w)))
          );
          dy = clamp(
            dy,
            Math.min(0, Math.max(...Array.from(chosen, (o) => -o.y))),
            Math.max(0, Math.min(...Array.from(chosen, (o) => geo.h - o.y - o.h)))
          );
          for (const o of chosen) {
            o.x += dx;
            o.y += dy;
            o.spin = ((o.spin || 0) + angle) % 360;
          }
        }
        dlg.close();
        apply(
          { ...page(), objects },
          objects.findIndex((o) => chosen.has(o) && !o.hidden)
        );
        return;
      }
      draw();
    };
  };
  paper.oncontextmenu = (e) => {
    if (busy || drag || !geo || mode === 'pan') return;
    e.preventDefault();
    if (mode === 'select') {
      clearSelection();
      selected = objectAt(coords(e));
      sync();
      refresh();
    }
    const dlg = panel('<h3>Page actions</h3><div class="row"></div>');
    const row = dlg.querySelector('div');
    for (const key of [
      'change',
      'paragraph',
      'adjust',
      'copy',
      'paste',
      'front',
      'back',
      'layers',
      'delete',
      'undo',
    ]) {
      const target = act(key);
      if (target.hidden || target.disabled) continue;
      const b = document.createElement('button');
      b.textContent = target.textContent.trim();
      b.onclick = () => {
        dlg.close();
        target.click();
      };
      row.append(b);
    }
    const close = document.createElement('button');
    close.textContent = 'Close';
    close.onclick = () => dlg.close();
    row.append(close);
  };

  act('change').onclick = () => textDialog();
  act('cancel').onclick = () => dialog.close();

  let clipboard = session.shared.clipboard,
    sourceImage = null,
    imagePixels = prior?.imagePixels || 0;
  const imageDialog = el('#ed-image'),
    preview = el('#ed-image canvas'),
    threshold = el('#ed-threshold'),
    removeBg = el('#ed-remove-bg');
  const adjust = adjustments(imageDialog);
  adjust.panel.oninput = previewImage;
  let modifying = false;
  function showImage(modify) {
    modifying = modify;
    adjust.reset();
    threshold.value = 228;
    removeBg.checked = false;
    el('#ed-image-title').textContent = modify ? 'Edit image' : 'Insert image';
    act('image-use').textContent = modify ? 'Apply' : 'Insert';
    previewImage();
    imageDialog.showModal();
  }
  act('cycle').onclick = () => {
    if (!images.length || busy) return;
    originalImage =
      images[(images.findIndex((i) => i.id === originalImage?.id) + 1) % images.length];
    refresh();
    sync();
  };
  act('adjust').onclick = () => {
    if (originalImage)
      return run('Reading PDF image…', async () => {
        const { width, height, pixels } = await request('extractImage', {
          index,
          objectId: originalImage.id,
          budget: (mobile ? 5000000 : 18000000) - imagePixels,
        });
        signal.throwIfAborted();
        sourceImage = document.createElement('canvas');
        sourceImage.width = width;
        sourceImage.height = height;
        sourceImage
          .getContext('2d')
          .putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
        showImage(true);
      });
    const img = picked()?.asset?.canvas;
    if (!img) return;
    if (imagePixels + img.width * img.height > (mobile ? 5000000 : 18000000))
      return notice('Image memory limit. Save a copy first.');
    sourceImage = document.createElement('canvas');
    sourceImage.width = img.width;
    sourceImage.height = img.height;
    sourceImage.getContext('2d').drawImage(img, 0, 0);
    showImage(true);
  };
  for (const action of ['front', 'back'])
    act(action).onclick = () => {
      const o = picked();
      if (!o) return;
      const objects = page().objects.filter((x) => x !== o);
      if (action === 'front') objects.push(o);
      else objects.unshift(o);
      apply({ ...page(), objects }, objects.indexOf(o));
    };
  function previewImage() {
    if (!sourceImage) return;
    el('#ed-level').value = threshold.value;
    el('#ed-threshold-wrap').hidden = !removeBg.checked;
    adjust.draw(sourceImage, preview, removeBg.checked, +threshold.value, true);
  }
  removeBg.addEventListener('change', previewImage, { signal });
  threshold.addEventListener('input', previewImage, { signal });
  function clearImage() {
    release(sourceImage);
    sourceImage = null;
    preview.width = preview.height = 1;
  }
  imageDialog.onclose = clearImage;
  act('image-cancel').onclick = () => imageDialog.close();
  act('insert').onclick = () => loadPicture(false);
  act('swap').onclick = () => loadPicture(true);
  const loadPicture = (swap) =>
    chooseFiles('.png,.jpg,.jpeg,.webp', false, ([image]) => {
      if (signal.aborted) return;
      run('Preparing image…', async () => {
        sourceImage = await readImage(image, (mobile ? 5000000 : 18000000) - imagePixels);
        if (signal.aborted) {
          clearImage();
          return;
        }
        showImage(swap);
        if (swap) el('#ed-image-title').textContent = 'Replace image';
      });
    });
  function insertObject(o) {
    const next = placed(o, geo);
    apply({ ...page(), objects: [...page().objects, next] }, page().objects.length);
    const r = paper.getBoundingClientRect(),
      v = view.getBoundingClientRect();
    view.scrollBy(
      r.left - v.left + (next.x + next.w / 2) * scale - v.width / 2,
      r.top - v.top + (next.y + next.h / 2) * scale - v.height / 2
    );
    view.focus({ preventScroll: true });
  }
  act('image-use').onclick = () => {
    if (!sourceImage || busy) return;
    const canvas = document.createElement('canvas');
    adjust.draw(sourceImage, canvas, removeBg.checked, +threshold.value, false);
    imagePixels += canvas.width * canvas.height;
    if (modifying && originalImage) {
      const o = originalImage,
        ratio = Math.min(o.w / canvas.width, o.h / canvas.height);
      const w = ratio * canvas.width,
        h = ratio * canvas.height;
      imageDialog.close();
      replaceOriginal({
        kind: 'image',
        asset: { canvas },
        color: '#000000',
        weight: 1,
        x: o.x + (o.w - w) / 2,
        y: o.y + (o.h - h) / 2,
        w,
        h,
      });
      return;
    }
    if (modifying) {
      const o = picked(),
        ratio = Math.min(o.w / canvas.width, o.h / canvas.height);
      imageDialog.close();
      updateObject({ ...o, w: ratio * canvas.width, h: ratio * canvas.height, asset: { canvas } });
      return;
    }
    const ratio = Math.min((geo.w * 0.38) / canvas.width, (geo.h * 0.32) / canvas.height);
    const w = canvas.width * ratio,
      h = canvas.height * ratio;
    const r = paper.getBoundingClientRect(),
      v = view.getBoundingClientRect();
    imageDialog.close();
    insertObject({
      kind: 'image',
      asset: { canvas },
      color: '#000000',
      weight: 1,
      x: (geo.w - w) / 2,
      y: (v.top + v.height / 2 - r.top) / scale - h / 2,
      w,
      h,
    });
  };
  function copySelection() {
    if (!picked() && !selectedWords.length) return;
    if (!picked()) {
      const selection = selectedWords.slice();
      const style = styleOf(selection[0]);
      run('Copying text…', async () => {
        const text = readSelection(selection);
        await prepareFont(style.face, style.bold, text);
        clipboard = replaceLabel(selection, text, geo, style);
      });
      return;
    }
    clipboard = { ...picked() };
    act('paste').disabled = false;
    status('Copied. Paste on another page or editor tab.');
  }
  function pasteSelection() {
    if (!clipboard) return;
    const o = clipboard;
    insertObject({
      ...o,
      x: o.x + 14 > geo.w - o.w ? Math.max(0, o.x - 14) : o.x + 14,
      y: o.y + 14 > geo.h - o.h ? Math.max(0, o.y - 14) : o.y + 14,
    });
    clipboard = { ...picked() };
  }
  act('copy').onclick = copySelection;
  act('paste').onclick = pasteSelection;
  // Search operates on the original word IDs plus the editable objects.
  // Untouched pages are inspected one at a time without allocating page bitmaps.
  const searchBox = el('#ed-search'),
    query = el('#ed-query'),
    replacement = el('#ed-replacement'),
    hitInfo = el('#ed-hit');
  let hits = [],
    cursor = -1,
    searchKey = '',
    skipped = 0;
  function invalidate() {
    hits = [];
    cursor = -1;
    searchKey = '';
    hitInfo.textContent = 'Press Enter or use the arrows to find text.';
  }
  function closeSearch() {
    if (busy) return;
    searchBox.hidden = true;
    invalidate();
    act('find').setAttribute('aria-pressed', 'false');
    view.focus({ preventScroll: true });
  }
  function openSearch() {
    searchBox.hidden = false;
    act('find').setAttribute('aria-pressed', 'true');
    if (selectedWords.length) {
      query.value = readSelection(selectedWords).split('\n')[0].slice(0, 240);
      invalidate();
    }
    query.focus();
    query.select();
  }
  act('find').onclick = () => (searchBox.hidden ? openSearch() : closeSearch());
  act('find-close').onclick = closeSearch;
  query.addEventListener('input', invalidate, { signal });
  for (const key of ['case', 'whole', 'current']) el('#ed-' + key).onchange = invalidate;
  function keyForSearch() {
    return JSON.stringify([
      query.value,
      el('#ed-case').checked,
      el('#ed-whole').checked,
      el('#ed-current').checked ? index : -1,
      current,
    ]);
  }
  async function collect() {
    const key = keyForSearch();
    if (searchKey === key) return;
    invalidate();
    const term = query.value.trim().replace(/\s+/g, ' ');
    if (!term) throw Error('Enter the word or phrase to find.');
    skipped = 0;
    const list = [],
      only = el('#ed-current').checked;
    for (let i = only ? index : 0; i < (only ? index + 1 : total); i++) {
      signal.throwIfAborted();
      hitInfo.textContent = 'Searching page ' + (i + 1) + ' of ' + total + '…';
      const data = await request('inspect', { index: i });
      if (data.tooDense) skipped++;
      const model = pages.get(i) || { geo: data.geo, deleted: [], objects: [] };
      const found = findOnPage(
        model,
        data.words,
        term,
        el('#ed-case').checked,
        el('#ed-whole').checked
      );
      if (list.length + found.length > 2000)
        throw Error('Over 2,000 matches. Use a narrower search or This page only.');
      for (const hit of found) list.push({ index: i, model, ...hit });
    }
    hits = list;
    searchKey = key;
    if (!hits.length)
      hitInfo.textContent =
        'No matches in editable text.' + (skipped ? ' Dense pages skipped: ' + skipped : '');
  }
  async function showHit(n) {
    const hit = hits[n];
    if (index !== hit.index) await render(hit.index, hit.model);
    clearSelection();
    mode = 'select';
    if (hit.group) selectedWords = hit.group.map((s) => s.word);
    else selected = hit.object;
    cursor = n;
    const o = picked() || selectedWords[0];
    hitInfo.textContent =
      n +
      1 +
      ' of ' +
      hits.length +
      ' · Page ' +
      (index + 1) +
      (skipped ? ' · Dense pages skipped: ' + skipped : '');
    const p = paper.getBoundingClientRect(),
      r = view.getBoundingClientRect();
    view.scrollBy(
      p.left - r.left + (o.x + o.w / 2) * scale - r.width / 2,
      p.top - r.top + (o.y + o.h / 2) * scale - r.height / 2
    );
  }
  function find(step) {
    run('Finding text…', async () => {
      await collect();
      if (!hits.length) return;
      let n =
        cursor < 0
          ? step < 0
            ? hits.findLastIndex((h) => h.index <= index)
            : hits.findIndex((h) => h.index >= index)
          : cursor + step;
      if (n < 0) n = step < 0 ? hits.length - 1 : 0;
      await showHit(n % hits.length);
    });
  }
  function replaceMatches(all) {
    run('Checking replacement…', async () => {
      await collect();
      if (!hits.length) return;
      const hit = hits[cursor];
      const selectedHit =
        hit &&
        hit.index === index &&
        (hit.group
          ? hit.group.length === selectedWords.length &&
            hit.group.every((s, i) => selectedWords[i].id === s.word.id)
          : hit.object === selected);
      if (!all && !selectedHit) {
        await showHit(
          Math.max(
            0,
            hits.findIndex((h) => h.index >= index)
          )
        );
        hitInfo.textContent += ' · Review, then press Replace again.';
        return;
      }
      const value = replacement.value;
      const targets = all ? hits : [hits[cursor]];
      if (
        (all || !value.trim()) &&
        !confirm(
          (value.trim() ? 'Replace ' : 'Delete ') +
            targets.length +
            ' match(es) in editable text? You can undo this in one step.'
        )
      )
        return;
      const groups = new Map();
      for (const h of targets) {
        if (!groups.has(h.index)) groups.set(h.index, []);
        groups.get(h.index).push(h);
      }
      const faces = new Map();
      for (const h of targets) {
        const style = h.group ? styleOf(h.group[0].word) : h.model.objects[h.object];
        const key = style.face + '-' + style.bold;
        if (!faces.has(key)) faces.set(key, prepareFont(style.face, style.bold, value + h.text));
      }
      await Promise.all(faces.values());
      const batch = [];
      for (const [idx, matches] of groups) {
        signal.throwIfAborted();
        const before = matches[0].model;
        const after = substitute(before, matches, value);
        if (after.deleted.length > before.deleted.length) {
          hitInfo.textContent = 'Checking page ' + (idx + 1) + '…';
          try {
            await request('inspect', { index: idx, validate: true, deleted: after.deleted });
          } catch (e) {
            hitInfo.textContent = 'Page ' + (idx + 1) + ' could not be edited. No changes applied.';
            throw e;
          }
        }
        batch.push({ index: idx, before, after });
      }
      const focus = batch.find((b) => b.index === index) || batch[0];
      await render(focus.index, focus.after);
      for (const b of batch) pages.set(b.index, b.after);
      const entry = { ...focus, batch, old: current, revision: ++serial };
      undo.push(entry);
      if (undo.length > 100) undo.shift();
      redo.length = 0;
      current = entry.revision;
      clearSelection();
      clearResult();
      mode = 'select';
      hitInfo.textContent =
        'Updated ' +
        targets.length +
        ' match(es) on ' +
        groups.size +
        ' page(s). Check spacing before saving.' +
        (skipped ? ' Dense pages skipped: ' + skipped : '');
    });
  }
  act('find-next').onclick = () => find(1);
  act('find-prev').onclick = () => find(-1);
  act('replace-one').onclick = () => replaceMatches(false);
  act('replace-all').onclick = () => replaceMatches(true);
  searchBox.onkeydown = (e) => {
    if (e.key === 'Escape') closeSearch();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      query.focus();
      query.select();
    }
    if (e.key === 'Enter' && [query, replacement].includes(e.target)) {
      e.preventDefault();
      if (e.target === query) find(e.shiftKey ? -1 : 1);
      else replaceMatches(false);
    }
  };

  function coords(e) {
    const r = paper.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - r.left) * geo.w) / r.width, 0, geo.w),
      y: clamp(((e.clientY - r.top) * geo.h) / r.height, 0, geo.h),
    };
  }
  function wordAt(p) {
    return (
      words.find((w) => inside(w, p)) || words.find((w) => inside(w, p, Math.min(5, 3 / scale)))
    );
  }
  function objectAt(p) {
    const objects = page().objects;
    for (let n = objects.length - 1; n >= 0; n--) if (hit(objects[n], p, 4 / scale)) return n;
    return -1;
  }
  function hover(e) {
    if (mode !== 'select' && mode !== 'original') return;
    const p = coords(e);
    const obj = mode === 'select' && objectAt(p) >= 0;
    const near = mode === 'original' ? wordAt(p) : null;
    if (highlight !== near) {
      highlight = near;
      refresh();
    }
    paper.style.cursor = obj ? 'move' : near || mode === 'original' ? 'text' : 'default';
  }
  function marquee(p, gesture) {
    const area = bounds(gesture.start, p);
    gesture.preview = gesture.moved ? area : null;
    const under = wordAt(p);
    let selection = gesture.moved ? words.filter((w) => intersects(w, area)) : under ? [under] : [];
    if (gesture.additive) {
      const prior = new Set(gesture.previous);
      for (const w of selection)
        if (prior.has(w)) prior.delete(w);
        else prior.add(w);
      selection = words.filter((w) => prior.has(w));
    }
    selectedWords = selection;
  }
  paper.onpointerdown = (e) => {
    if (!geo || busy || drag || !e.isPrimary || e.button !== 0) return;
    if (mode === 'pan' && e.pointerType === 'touch') return;
    e.preventDefault();
    view.focus({ preventScroll: true });
    const p = coords(e);
    if (mode === 'photos') {
      const hits = images
        .filter((i) => inside(i, p))
        .reverse()
        .sort((a, b) => a.w * a.h - b.w * b.h);
      originalImage =
        hits[(hits.findIndex((i) => i.id === originalImage?.id) + 1) % hits.length] || null;
      refresh();
      sync();
      return;
    }
    paper.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      start: p,
      previous: selectedWords,
      previousIndex: selected,
      additive: e.shiftKey || e.ctrlKey || e.metaKey,
    };
    highlight = null;
    if (mode === 'pan') {
      Object.assign(drag, {
        action: 'pan',
        x: e.clientX + view.scrollLeft,
        y: e.clientY + view.scrollTop,
      });
      return;
    }
    const grip = e.target.dataset.grip;
    if (mode === 'select' || mode === 'original') {
      selected = mode === 'select' ? (e.target.closest('.ed-frame') ? selected : objectAt(p)) : -1;
      selectedWords = [];
      if (selected >= 0) {
        Object.assign(drag, {
          action: grip ? 'resize' : 'move',
          grip,
          original: picked(),
          preview: picked(),
        });
      } else if (mode === 'original') {
        drag.action = 'marquee';
        marquee(p, drag);
      } else {
        drag.action = 'deselect';
      }
    } else if (mode === 'text') {
      drag.action = 'text';
    } else {
      drag.action = 'create';
    }
    refresh();
  };
  function progress(e) {
    if (!geo || busy) return;
    if (!drag) {
      if (e.pointerType === 'mouse') hover(e);
      return;
    }
    if (e.pointerId !== drag.id) return;
    if (drag.action === 'pan') {
      view.scrollLeft = drag.x - e.clientX;
      view.scrollTop = drag.y - e.clientY;
      return;
    }
    const p = coords(e),
      s = drag.start,
      dx = p.x - s.x,
      dy = p.y - s.y;
    if (Math.hypot(dx, dy) * scale > 3) drag.moved = true;
    const o = drag.original;
    if (drag.action === 'move') {
      drag.preview = placed({ ...o, x: o.x + dx, y: o.y + dy }, geo);
      drag.guides = [];
      if (drag.moved && el('#ed-guides').checked && !e.altKey) {
        const result = snap(
          drag.preview,
          geo,
          page().objects.filter((_, i) => i !== selected),
          scale
        );
        drag.preview = result.o;
        drag.guides = result.guides;
      }
    } else if (drag.action === 'resize') {
      drag.preview = resize(
        o,
        drag.grip,
        {
          x: (drag.grip.includes('w') ? o.x : o.x + o.w) + dx,
          y: (drag.grip.includes('n') ? o.y : o.y + o.h) + dy,
        },
        geo,
        5 / scale
      );
      if (o.kind === 'image' && drag.grip.length === 2 && !e.shiftKey) {
        const left = drag.grip.includes('w'),
          top = drag.grip.includes('n');
        const factor = Math.min(
          Math.max(drag.preview.w / o.w, drag.preview.h / o.h),
          (left ? o.x + o.w : geo.w - o.x) / o.w,
          (top ? o.y + o.h : geo.h - o.y) / o.h
        );
        drag.preview = {
          ...o,
          w: o.w * factor,
          h: o.h * factor,
          x: o.x + (left ? o.w * (1 - factor) : 0),
          y: o.y + (top ? o.h * (1 - factor) : 0),
        };
      }
    } else if (drag.action === 'create') {
      if (e.shiftKey && (mode === 'ellipse' || mode === 'rectangle')) {
        const side = Math.min(Math.abs(dx), Math.abs(dy));
        p.x = s.x + Math.sign(dx) * side;
        p.y = s.y + Math.sign(dy) * side;
      }
      drag.preview = shape(mode, s, p, activeStyle(mode));
    } else if (drag.action === 'marquee') marquee(p, drag);
    refresh();
  }
  paper.onpointermove = progress;
  paper.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    progress(e);
    const done = drag;
    drag = null;
    if (paper.hasPointerCapture(e.pointerId)) paper.releasePointerCapture(e.pointerId);
    const o = done.preview;
    if (done.action === 'text') {
      textDialog(done.start);
      return;
    }
    if (done.action === 'create') {
      if (done.moved && (isLine(o) || Math.min(o.w, o.h) * scale >= 3)) updateObject(o);
      else {
        sync();
        refresh();
        status('Drag across the page to set the size.');
      }
    } else if (['move', 'resize'].includes(done.action) && done.moved) updateObject(o);
    else {
      sync();
      refresh();
    }
  };
  function cancelDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const old = drag;
    drag = null;
    selectedWords = old.previous;
    selected = old.previousIndex;
    if (paper.hasPointerCapture(old.id)) paper.releasePointerCapture(old.id);
    sync();
    refresh();
  }
  paper.onpointercancel = paper.onlostpointercapture = cancelDrag;
  paper.onpointerleave = () => {
    if (!drag && highlight) {
      highlight = null;
      refresh();
    }
  };
  paper.ondblclick = (e) => {
    if (!geo || busy || drag || mode !== 'original' || picked()) return;
    const word = wordAt(coords(e));
    if (word) {
      selectedWords = words.filter((w) => w.line === word.line);
      sync();
      refresh();
      textDialog(null, true);
    }
  };

  for (const b of $$('button[data-mode]', root))
    b.onclick = () =>
      switchMode(
        ['original', 'photos'].includes(mode) && mode === b.dataset.mode ? 'pan' : b.dataset.mode
      );
  act('save').onclick = save;
  act('delete').onclick = remove;
  act('undo').onclick = () => history(true);
  act('redo').onclick = () => history(false);
  act('next').onclick = () => navigate(index + 1);
  act('prev').onclick = () => navigate(index - 1);
  act('minus').onclick = () => navigate(index, zoom - 0.25);
  act('plus').onclick = () => navigate(index, zoom + 0.25);
  act('fit').onclick = () => navigate(index, 1);
  el('#ed-page').onchange = (e) => navigate(+e.target.value - 1);
  el('#ed-page').onkeydown = (e) => {
    if (e.key === 'Enter') e.target.blur();
  };
  const replace = (files) => {
    if (!busy) session.open(files);
  };
  state.drop = replace;

  window.addEventListener(
    'beforeunload',
    (e) => {
      if (session.unsaved()) {
        e.preventDefault();
        e.returnValue = true;
      }
    },
    { signal }
  );
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (a && a.hash !== location.hash && a.hash !== '#main' && !okToClose()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { capture: true, signal }
  );
  $('#tool-select').addEventListener(
    'change',
    (e) => {
      if (!okToClose()) {
        e.target.value = 'edit';
        e.stopImmediatePropagation();
      }
    },
    { capture: true, signal }
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        !geo ||
        busy ||
        document.querySelector('dialog[open]') ||
        e.target.matches('input,textarea,select,[contenteditable]')
      )
        return;
      const key = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      if (key === 'escape') {
        cancelDrag();
        if (!searchBox.hidden) closeSearch();
        switchMode('pan');
        return;
      }
      if (drag) return;
      if (ctrl && key === 'f') openSearch();
      else if (ctrl && key === 'c' && (picked() || selectedWords.length)) copySelection();
      else if (ctrl && key === 'v' && clipboard) pasteSelection();
      else if (ctrl && key === 'z') history(!e.shiftKey);
      else if (ctrl && key === 'y') history(false);
      else if (ctrl && key === 's') save();
      else if (ctrl && key === 'a' && mode === 'original') {
        selectedWords = words.slice();
        sync();
        refresh();
      } else if (key === 'delete' || key === 'backspace') remove();
      else if (
        key === 'enter' &&
        !e.target.closest('button') &&
        mode === 'original' &&
        selectedWords.length
      )
        textDialog();
      else if (key.startsWith('arrow') && picked()) {
        const o = picked(),
          delta = e.shiftKey ? 10 : 1;
        updateObject(
          placed(
            {
              ...o,
              x: o.x + (key === 'arrowleft' ? -delta : key === 'arrowright' ? delta : 0),
              y: o.y + (key === 'arrowup' ? -delta : key === 'arrowdown' ? delta : 0),
            },
            geo
          )
        );
      } else return;
      e.preventDefault();
    },
    { signal }
  );

  if (prior) {
    serial = prior.serial;
    current = prior.current;
    saved = prior.saved;
  }
  session.attach({
    dirty,
    busy: () => busy || !!drag,
    snapshot: () => ({
      pages: [...pages],
      undo: undo.slice(),
      redo: redo.slice(),
      current,
      saved,
      serial,
      imagePixels,
      index,
      zoom,
    }),
  });
  busy = false;
  await run('Opening PDF locally…', async () => {
    const result = await request('open', { file: await file.arrayBuffer() });
    total = result.total;
    const start = prior?.index || 0;
    await Promise.all(
      [...pages.values()].flatMap((p) =>
        p.objects
          .filter((o) => o.kind === 'text')
          .map((o) => prepareFont(o.face, o.bold, o.text).catch(() => {}))
      )
    );
    await render(start, pages.get(start), prior?.zoom || 1);
    setTimeout(() => {
      if (signal.aborted || navigator.connection?.saveData) return;
      warmFonts();
      import('../editor/embedding.js').then((m) => m.preload()).catch(() => {});
    }, 350);
    if (innerWidth <= 800 || innerHeight < 850) el('.ed').scrollIntoView({ block: 'start' });
  });
}
