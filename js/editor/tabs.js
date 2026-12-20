import { store } from '../storage.js';
import { checkFiles, errorText, mobile } from '../core.js';
import { state, notice, chooseFiles } from '../ui.js';

function pack(snapshot) {
  const assets = new Map(),
    pages = [];
  for (const [index, p] of snapshot.pages) {
    if (!p.deleted.length && !p.removedImages?.length && !p.objects.length) continue;
    const objects = p.objects.map((o) => {
      if (!o.asset) return o;
      if (!assets.has(o.asset)) {
        const c = o.asset.canvas;
        assets.set(o.asset, c.getContext('2d').getImageData(0, 0, c.width, c.height));
      }
      return { ...o, asset: assets.get(o.asset) };
    });
    pages.push([index, { ...p, objects }]);
  }
  return { pages, index: snapshot.index, zoom: snapshot.zoom, imagePixels: snapshot.imagePixels };
}
function unpack(data) {
  const assets = new Map();
  for (const [, p] of data.pages)
    for (const o of p.objects)
      if (o.asset) {
        if (!assets.has(o.asset)) {
          const c = document.createElement('canvas');
          c.width = o.asset.width;
          c.height = o.asset.height;
          c.getContext('2d').putImageData(o.asset, 0, 0);
          assets.set(o.asset, { canvas: c });
        }
        o.asset = assets.get(o.asset);
      }
  return { ...data, undo: [], redo: [], current: 1, serial: 1, saved: 0 };
}
export async function recovery(host, signal, restore) {
  const wrap = document.createElement('section');
  host.append(wrap);
  wrap.className = 'drafts';
  try {
    const ids = await store('drafts', 'getAllKeys');
    if (signal.aborted || !ids.length) return;
    wrap.innerHTML =
      '<h3>Recover editor drafts</h3><p class="note">Saved on this device. Delete any copies you no longer need.</p>';
    for (const id of ids) {
      const row = document.createElement('div');
      row.className = 'row';
      const label = document.createElement('span');
      label.textContent = id.slice(37);
      const open = document.createElement('button');
      open.textContent = 'Restore';
      const del = document.createElement('button');
      del.textContent = 'Delete draft';
      open.onclick = async () => {
        try {
          const data = await store('drafts', 'get', id);
          if (!data) throw Error('Draft not available.');
          if (!signal.aborted)
            restore({ file: data.file, id, auto: true, snapshot: unpack(data.snapshot) });
        } catch (e) {
          notice(errorText(e));
        }
      };
      del.onclick = async () => {
        if (!confirm('Delete this saved copy from the browser?')) return;
        try {
          await store('drafts', 'delete', id);
          row.remove();
          if (!wrap.querySelector('.row')) wrap.remove();
        } catch (e) {
          notice(errorText(e));
        }
      };
      row.append(label, open, del);
      wrap.append(row);
    }
  } catch {
    wrap.textContent = 'Recovery storage unavailable in this browser.';
  }
}
let pending;
export function empty({ main, signal, reload }) {
  return recovery(main, signal, (tab) => {
    pending = tab;
    state.files = [tab.file];
    reload();
  });
}
export async function workspaceTabs(ctx, launch) {
  const { file, root, signal } = ctx;
  const create = (f) => ({
    file: f,
    id:
      (crypto.randomUUID?.() ||
        Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) =>
          n.toString(16).padStart(2, '0')
        ).join('')) +
      ' ' +
      f.name,
    auto: false,
  });
  const tabs = [pending?.file === file ? pending : create(file)];
  pending = null;
  let active = null,
    child,
    controls,
    switching = false;
  const shared = { clipboard: null };
  root.innerHTML =
    '<div class="desk-tabs"><div class="tab-names"></div><div class="row"><button id="tab-add">+ Open PDF</button><button id="tab-close">Close tab</button><label><input id="tab-auto" type="checkbox"> Auto Save</label><small role="status"></small></div></div><div class="desk-editor"></div>';
  const get = (s) => root.querySelector(s),
    names = get('.tab-names'),
    host = get('.desk-editor'),
    auto = get('#tab-auto'),
    status = get('small');
  function paint() {
    names.replaceChildren();
    for (const tab of tabs) {
      const b = document.createElement('button');
      b.textContent = tab.file.name;
      b.title = tab.file.name;
      b.setAttribute('aria-pressed', String(tab === active));
      b.onclick = () => switchTo(tab);
      names.append(b);
      if (tab === active) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    auto.checked = active.auto;
    status.textContent = active.message || '';
  }
  function persist(tab, snap) {
    if (!tab.auto) return;
    let data;
    try {
      data = pack(snap);
    } catch {
      notice('Could not prepare the recovery copy. Save a PDF now.');
      return;
    }
    tab.message = 'Saving draft…';
    if (active === tab) status.textContent = tab.message;
    tab.queue = (tab.queue || Promise.resolve())
      .then(() => store('drafts', 'put', tab.id, { file: tab.file, snapshot: data }))
      .then(() => {
        tab.message = 'Draft saved locally · ' + new Date().toLocaleTimeString();
      })
      .catch(() => {
        tab.message = 'Auto Save failed. Download a copy now.';
      })
      .finally(() => {
        if (tab === active && tab.auto) status.textContent = tab.message;
      });
  }
  function changed() {
    if (!active.auto) return;
    const tab = active;
    clearTimeout(tab.timer);
    status.textContent = 'Draft pending…';
    tab.timer = setTimeout(() => {
      tab.timer = null;
      if (tab === active) persist(tab, controls.snapshot());
    }, 400);
  }
  function flush() {
    if (active?.timer && controls) {
      clearTimeout(active.timer);
      active.timer = null;
      persist(active, controls.snapshot());
    }
  }
  function unsaved() {
    return tabs.some((t) =>
      t === active ? controls?.dirty() : t.snapshot?.current !== t.snapshot?.saved
    );
  }
  function allowed() {
    return !switching && !controls?.busy() && !signal.aborted;
  }
  async function switchTo(tab) {
    if (!allowed() || tab === active) return;
    switching = true;
    try {
      flush();
      if (active && controls) active.snapshot = controls.snapshot();
      child?.abort();
      child = new AbortController();
      active = tab;
      state.files = [tab.file];
      state.output = null;
      controls = null;
      paint();
      host.replaceChildren();
      get('.desk-tabs').inert = true;
      await launch({
        ...ctx,
        signal: child.signal,
        root: host,
        file: tab.file,
        session: {
          saved: tab.snapshot,
          shared,
          changed,
          unsaved,
          attach: (c) => (controls = c),
          open: add,
        },
      });
      if (controls) tab.snapshot = null;
    } catch (e) {
      notice(errorText(e));
    } finally {
      switching = false;
      get('.desk-tabs').inert = false;
    }
  }
  function add(files) {
    if (!allowed() || !files.length) return;
    try {
      if (!files.every((f) => /\.pdf$/i.test(f.name))) throw Error('Choose PDF files.');
      if (files.length + tabs.length > (mobile ? 4 : 8))
        throw Error('Close an editor tab before opening more files.');
      checkFiles([...tabs.map((t) => t.file), ...files]);
      const next = files.map(create);
      tabs.push(...next);
      switchTo(next[0]);
    } catch (e) {
      notice(errorText(e));
    }
  }
  function close() {
    if (!allowed()) return;
    if (
      controls?.dirty() &&
      !confirm(
        active.auto ? 'Close this tab and keep its draft?' : 'Discard unsaved changes in this tab?'
      )
    )
      return;
    flush();
    const i = tabs.indexOf(active);
    tabs.splice(i, 1);
    if (!tabs.length) {
      state.files = [];
      state.output = null;
      ctx.reload();
    } else switchTo(tabs[Math.min(i, tabs.length - 1)]);
  }
  get('#tab-add').onclick = () => chooseFiles('.pdf', true, add);
  get('#tab-close').onclick = close;
  auto.onchange = async () => {
    const tab = active;
    if (auto.checked) {
      if (
        !controls ||
        !confirm(
          'Store this PDF and applied edits unencrypted in this browser for recovery? Anyone with this browser profile may access it. Avoid shared devices.'
        )
      ) {
        auto.checked = false;
        return;
      }
      tab.auto = true;
      persist(tab, controls.snapshot());
    } else {
      if (!confirm('Stop Auto Save and remove this recovery copy?')) {
        auto.checked = true;
        return;
      }
      clearTimeout(tab.timer);
      tab.timer = null;
      tab.auto = false;
      tab.message = '';
      status.textContent = '';
      auto.disabled = true;
      try {
        await tab.queue;
        await store('drafts', 'delete', tab.id);
        tab.message = 'Draft removed.';
      } catch {
        tab.message = 'Removal failed. Check saved drafts.';
      } finally {
        auto.disabled = false;
        if (tab === active) status.textContent = tab.message;
      }
    }
  };
  window.addEventListener('pagehide', flush, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) flush();
    },
    { signal }
  );
  signal.addEventListener(
    'abort',
    () => {
      flush();
      child?.abort();
      shared.clipboard = null;
      tabs.length = 0;
    },
    { once: true }
  );
  await switchTo(tabs[0]);
}
