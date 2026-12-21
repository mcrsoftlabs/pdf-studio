import '../version.js';
import { dashboard, title, category, ml } from './dashboard.js';
import { $, $$, LOCAL, ROOT, esc, errorText } from './core.js';
import { icon } from './icons.js';
import { store } from './storage.js';
import { tools, allTools, categories, byId, loadTool } from './catalog.js';
import { state, button, notice, chooseFiles, acceptBatch, toolIcon } from './ui.js';
import { workspace } from './studio.js';
import { workflows } from './workflows.js';

const main = $('#main'),
  appearance = $('#appearance'),
  dialog = $('#settings');
let lifetime,
  installEvent,
  registration,
  filter = 'All',
  query = '';
const themeIcon = () =>
  (appearance.innerHTML = icon(
    { light: 'sun', dark: 'moon', system: 'sun-moon' }[LOCAL.get('theme', 'system')],
    20
  ));
themeIcon();
$('#privacy').innerHTML = icon('shield-check', 17) + 'Local only';
appearance.onclick = () => {
  dialog.innerHTML = `<div class="spread"><h2>Appearance</h2>${button('close-dialog', 'x', '', 'square')}</div>
    <h3>Theme</h3><div class="row">${['system', 'light', 'dark']
      .map(
        (t, i) =>
          `<button data-theme-choice="${t}">${icon(['monitor', 'sun', 'moon'][i], 17)}${t[0].toUpperCase() + t.slice(1)}</button>`
      )
      .join('')}</div>
    <h3>Accent color</h3><div class="row">${['violet', 'blue', 'green', 'rose'].map((t) => `<button class="swatch" data-accent-choice="${t}" aria-label="${t}" data-accent="${t}">${icon('check')}</button>`).join('')}</div>`;
  $('#close-dialog').setAttribute('aria-label', 'Close appearance');
  $('#close-dialog').onclick = () => dialog.close();
  for (const [key, defaultValue] of [
    ['theme', 'system'],
    ['accent', 'violet'],
  ]) {
    const group = $$('[data-' + key + '-choice]', dialog);
    const update = (v) =>
      group.forEach((b) => b.setAttribute('aria-pressed', b.dataset[key + 'Choice'] === v));
    update(document.documentElement.dataset[key] || defaultValue);
    group.forEach(
      (b) =>
        (b.onclick = () => {
          const v = b.dataset[key + 'Choice'];
          if (key === 'accent') {
            LOCAL.set('custom', '');
            for (const k of ['accent', 'hover', 'soft'])
              document.documentElement.style.removeProperty('--' + k);
          }
          LOCAL.set(key, v);
          document.documentElement.dataset[key] = v;
          update(v);
          themeIcon();
        })
    );
  }
  dialog.showModal();
};
function go(id) {
  const next = '#' + (byId(id) ? 'tool/' + id : id);
  if (next === location.hash) route();
  else location.hash = next;
}
function openFromHome(files) {
  const first = files[0];
  if (!first) return;
  const id = /\.pdf$/i.test(first.name)
    ? files.length > 1
      ? 'merge'
      : 'studio'
    : tools.find(
        (t) =>
          t.category === 'Convert to PDF' &&
          t.accept.split(',').some((s) => first.name.toLowerCase().endsWith(s))
      )?.id;
  if (!id) return notice('Choose a PDF, Office document, HTML file, or image.');
  const t = byId(id);
  if (acceptBatch(files, t?.accept || '.pdf', !!t?.multi)) go(id);
}
function home() {
  main.replaceChildren($('#home').content.cloneNode(true));
  dashboard(main);
  state.drop = openFromHome;
  const faster = document.createElement('section');
  faster.className = 'faster';
  faster.innerHTML = `<h2>Work faster</h2><div class="info-grid">
    <a href="#studio" class="panel">${toolIcon({ symbol: 'panels-top-left', tone: 'purple' })}<div><h3>Studio workspace</h3><p>Preview a document and switch between tools.</p></div>${icon('arrow-right')}</a>
    <a href="#workflows" class="panel">${toolIcon({ symbol: 'workflow', tone: 'teal' })}<div><h3>Workflows</h3><p>Save a sequence of steps and run it again.</p></div>${icon('arrow-right')}</a></div>`;
  main.append(faster);
  const open = $('#open');
  open.innerHTML = icon('folder-open', 20) + (ml ? 'PDF തുറക്കുക' : 'Open PDF');
  open.onclick = () => chooseFiles('.pdf', true, openFromHome);
  if (state.files.length) {
    const resume = state.files[0].name.toLowerCase().endsWith('.pdf')
      ? state.files.length > 1
        ? 'tool/merge'
        : 'studio'
      : 'tool/' +
        tools.find(
          (t) =>
            t.category === 'Convert to PDF' &&
            t.accept.split(',').some((ext) => state.files[0].name.toLowerCase().endsWith(ext))
        )?.id;
    const banner = document.createElement('div');
    banner.className = 'session';
    banner.innerHTML = `<a href="#${resume}">${icon('file-text', 16)}Resume · ${esc(state.files[0].name)}</a>${button('clear-session', 'x', 'Clear files', 'subtle')}`;
    $('.hero').after(banner);
    $('#clear-session').onclick = () => {
      state.files = [];
      state.output = null;
      home();
    };
  }
  const cards = $('#cards'),
    filters = $('#filters'),
    views = $('#views'),
    search = $('.search input');
  $('#magnifier').innerHTML = icon('search', 18);
  search.value = query;
  let view = LOCAL.get('layout', 'grid');
  // Warm only the intended tool, never fetch document data.
  const warm = (e) => {
    const link = e.target.closest('a[href^="#tool/"]');
    if (!link || navigator.connection?.saveData) return;
    const id = link.hash.slice(6);
    if (byId(id)) loadTool(id).catch(() => {});
  };
  cards.onfocusin = warm;
  cards.onpointerdown = warm;
  const favorites = new Set(LOCAL.get('favorites', []));
  const render = () => {
    const q = query.trim().toLowerCase();
    faster.hidden = Boolean(q) || filter !== 'All';
    const list = (filter === 'All' ? allTools : tools).filter(
      (t) =>
        (filter === 'All' ||
          filter === t.category ||
          (filter === 'Favorites' && favorites.has(t.id))) &&
        (title(t) + ' ' + t.name + ' ' + t.description + ' ' + t.category).toLowerCase().includes(q)
    );
    $('#count').textContent = list.length;
    for (const b of $$('button', filters))
      b.setAttribute('aria-pressed', b.dataset.filter === filter);
    for (const b of $$('button', views)) b.setAttribute('aria-pressed', b.dataset.view === view);
    cards.className = view;
    cards.innerHTML = list.length
      ? list
          .map(
            (t) => `<article class="tool">
      <a href="#tool/${t.id}" aria-label="${t.name}">${toolIcon(t)}
        <div><h3>${title(t)}</h3><p>${t.description}</p></div>
      </a>
      <button class="favorite square" data-id="${t.id}" title="${favorites.has(t.id) ? 'Remove from' : 'Add to'} favorites" aria-label="Favorite ${t.name}" aria-pressed="${favorites.has(t.id)}">${icon('star', 17)}</button>
    </article>`
          )
          .join('')
      : `<div class="empty">${icon(filter === 'Favorites' ? 'star' : 'search-x', 32)}
      <h3>${filter === 'Favorites' && !q ? 'Star a tool to keep it here' : 'No matching tools'}</h3>
      <button type="button" id="reset">Show all tools</button></div>`;
    if ($('#reset'))
      $('#reset').onclick = () => {
        filter = 'All';
        query = search.value = '';
        render();
      };
  };
  filters.innerHTML = ['All', ...categories, 'Favorites']
    .map(
      (c) =>
        `<button type="button" data-filter="${c}">${c === 'Favorites' ? icon('star', 15) : ''}${category(c)}</button>`
    )
    .join('');
  views.innerHTML = ['grid', 'list']
    .map(
      (key, i) =>
        `<button data-view="${key}" class="square" aria-label="${key} view">${icon(i ? 'list' : 'layout-grid', 17)}</button>`
    )
    .join('');
  filters.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    filter = b.dataset.filter;
    render();
    b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  };
  views.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    view = b.dataset.view;
    LOCAL.set('layout', view);
    render();
  };
  cards.onclick = (e) => {
    const b = e.target.closest('.favorite');
    if (!b) return;
    const id = b.dataset.id;
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    LOCAL.set('favorites', [...favorites]);
    render();
    $('[data-id="' + id + '"]', cards)?.focus({ preventScroll: true });
  };
  search.oninput = () => {
    query = search.value;
    render();
  };
  render();
}
function aiSettings() {
  main.innerHTML = `<div class="route-intro"><h1>AI settings</h1><p>Choose how PDF Studio processes text on this device.</p></div>
    <div class="info-grid">
    <section class="panel"><h2>${icon('sparkles')} Summaries</h2>
      <p>Sentence ranking works offline in this app. The optional browser model can rewrite text and may need an initial download. Check generated text against the original.</p>
      <label class="field"><span>Summary engine</span><select id="summary"><option value="extract">Local sentence ranking</option><option value="browser">Browser AI with local fallback</option></select></label>
      <p>Browser Summarizer API · ${'Summarizer' in self ? 'Detected' : 'Unavailable here'}</p><a class="more-link" href="#tool/summarize">Summarize a PDF ${icon('arrow-right')}</a>
    </section>
    <section class="panel"><h2>${icon('languages')} Translation</h2><p>English ↔ Malayalam and English ↔ Spanish work offline with bundled Bergamot models. Prepare offline files before disconnecting.</p>
      <p>Other languages require your browser’s on-device Translator API. Support depends on the language pair and device. The browser may download a language pack.</p>
      <p>Browser Translator API · ${'Translator' in self ? 'Detected' : 'Unavailable here'}</p><a class="more-link" href="#tool/translate">Translate a PDF ${icon('arrow-right')}</a>
    </section></div>`;
  $('#summary').value = LOCAL.get('summary', 'extract');
  $('#summary').onchange = (e) =>
    notice(LOCAL.set('summary', e.target.value) ? 'Preference saved.' : 'Storage is unavailable.');
}
function about() {
  main.innerHTML = `<div class="route-intro"><h1>PDF Studio v${globalThis.PDFSTUDIO_VERSION} Professional Edition</h1><details><summary>What’s new · Version history</summary><p>10.0 · Paragraph editing, grid, object rotation and layers<br>9.8 · Personal dashboard and Malayalam navigation<br>9.7 · Signature report, metadata, flattening and redaction suggestions<br>9.6 · Scan conversion, batch export and OCR review<br>9.5 · Office tools<br>9.4 · PDF reader</p><a href="./lib/cms/LICENSES.txt">Signature library notices</a></details><p>A browser workspace for private document processing.<br>
    Designed and Developed by <strong style="white-space: nowrap; color: var(--ink)">Mithun C Nair</strong></p></div>
    <div class="info-grid">
    <section class="panel"><h2>${icon('shield-check')} Your files</h2>
    <p>PDF operations run in this tab and local workers. No document uploads, tracking scripts or cloud AI services are used.</p>
    <p>Closing clears in-memory files. Optional Auto Save keeps unencrypted recovery copies in this browser. Manage them in Edit PDF before opening a file. Saved seals use a separate passphrase. Your downloads remain on the device. Settings, favorites and saved workflow options stay in this browser. Fonts you save stay in this browser until forgotten or site storage is cleared. Use a trusted origin for sensitive files.</p>
    ${button('forget', 'trash-2', 'Clear working files')}</section>
    <section class="panel"><h2>${icon('download')} Work offline</h2>
    <p>The shell is saved on first visit. Other tools and language packs are saved when used. Prepare the whole app now to use every bundled tool offline, including OCR and translation (about 112 MiB).</p>
    <div class="row">${button('prepare', 'download', 'Prepare offline files', 'primary')}${installEvent ? button('install', 'plus', 'Install app') : ''}</div>
    <div id="prepare-status" role="status"></div><p>Use your browser’s install option or Add to Home Screen. Browser storage can be evicted. Refresh the offline files after updates.</p></section>
    <section class="panel"><h2>${icon('file-check-2')} Working copies</h2>
    <p>Keep the original. Edits can invalidate digital signatures. The signature tool adds a visual mark. Cropping only changes the visible box. Use Redact to rebuild pages without the original objects.</p>
    <p>Office imports are best-effort conversions. Review layout, OCR, extracted tables and translations before sharing. Check archival results with a PDF/A validator.</p></section>
    <section class="panel"><h2>${icon('layers')} Under the hood</h2>
    <p>PDF.js renders documents. HarfBuzz shapes Malayalam text for the editor. pdf-lib creates and edits them. qpdf provides AES-256 password protection. Tesseract recognizes English and Malayalam scans.</p>
    <p>Page rendering uses device-aware limits. For large files, process a few pages at a time.</p>
    <a class="more-link" href="./lib/LICENSES.txt" target="_blank" rel="noopener">Third-party notices ${icon('arrow-up-right', 16)}</a></section></div>`;
  $('#forget').onclick = () => {
    state.files = [];
    state.output = null;
    notice('Working files cleared. Previously stored copies, drafts and seals remain.');
  };
  // Let prior users remove old copies without reading any PDF contents.
  const forget = $('#forget');
  store('recent', 'getAllKeys').then((keys) => {
    if (!keys.length || !forget.isConnected) return;
    const clear = document.createElement('button');
    clear.textContent = 'Delete old Recent Documents copies (' + keys.length + ')';
    clear.onclick = async () => {
      if (!confirm('Delete previously saved Recent Documents copies from this browser?')) return;
      try {
        await store('recent', 'clear');
        clear.remove();
        notice('Old copies deleted. Drafts and downloads are unchanged.');
      } catch { notice('Could not clear old copies.'); }
    };
    forget.after(clear);
  }).catch(() => {});
  $('#prepare').onclick = prepare;
  if ($('#install')) $('#install').onclick = () => installEvent?.prompt();
}
async function prepare() {
  const b = $('#prepare'),
    s = $('#prepare-status');
  b.disabled = true;
  s.textContent = 'Checking the offline worker…';
  try {
    const reg = await registration;
    if (!reg) throw Error('Use HTTPS or localhost in a browser that supports service workers.');
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error('Offline worker unavailable. Reload on a connection.')),
          18000
        )
      ),
    ]);
    const channel = new MessageChannel();
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error('Offline preparation timed out. Please retry.')),
        240000
      );
      channel.port1.onmessage = ({ data }) => {
        if (data.done) {
          clearTimeout(timer);
          channel.port1.close();
          resolve(data);
          return;
        }
        s.textContent = 'Saved or verified ' + data.count + ' of ' + data.total + ' assets';
      };
      ready.active.postMessage({ type: 'prepare' }, [channel.port2]);
    });
    s.textContent = result.missing.length
      ? 'Could not save ' +
        result.missing.length +
        ' files, including ' +
        result.missing[0] +
        '. Reconnect and retry.'
      : 'All bundled tools are ready offline.';
  } catch (e) {
    s.textContent = errorText(e);
  } finally {
    b.disabled = false;
  }
}
async function route() {
  lifetime?.abort();
  lifetime = new AbortController();
  const signal = lifetime.signal;
  state.drop = null;
  state.output = null;
  const hash = location.hash.slice(1);
  const tool = hash.startsWith('tool/') ? byId(hash.slice(5)) : null;
  if (tool) {
    const stats = LOCAL.get('usage', {});
    stats[tool.id] = (stats[tool.id] || 0) + 1;
    LOCAL.set('usage', stats);
  }
  const tab = tool
    ? 'studio'
    : ['studio', 'workflows', 'ai', 'about'].includes(hash)
      ? hash
      : 'tools';
  for (const a of $$('nav a')) {
    if (a.hash === '#' + tab) {
      a.setAttribute('aria-current', 'page');
      a.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    } else a.removeAttribute('aria-current');
  }
  document.title =
    (tool?.name || $('nav [aria-current]').textContent) +
    ' · PDF Studio v' +
    globalThis.PDFSTUDIO_VERSION;
  window.scrollTo(0, 0);
  main.replaceChildren();
  try {
    const ctx = { main, id: tool?.id || 'studio', signal, go, reload: route };
    if (tab === 'studio') await workspace(ctx);
    if (tab === 'workflows') workflows(ctx);
    if (tab === 'ai') aiSettings();
    if (tab === 'about') about();
    if (tab === 'tools') home();
  } catch (e) {
    if (!signal.aborted)
      main.innerHTML = `<div class="warning">${esc(errorText(e))}</div><a class="back" href="#tools">Return to all tools</a>`;
  }
}
window.addEventListener('hashchange', route);
window.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !dialog.open &&
    $('.search input') &&
    !e.target.matches('input,textarea')
  ) {
    e.preventDefault();
    $('.search input').focus();
  }
});
document.addEventListener('click', (e) => {
  if (e.target.closest('.skip')) {
    e.preventDefault();
    main.focus();
  }
});
const dragFile = (e) => e.dataTransfer?.types.includes('Files');
window.addEventListener('dragover', (e) => {
  if (!dragFile(e)) return;
  e.preventDefault();
  $('#drop').hidden = !state.drop || state.busy;
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('#drop').hidden = true;
});
window.addEventListener('drop', (e) => {
  if (!dragFile(e)) return;
  e.preventDefault();
  $('#drop').hidden = true;
  if (!state.busy && state.drop && e.dataTransfer.files.length)
    state.drop([...e.dataTransfer.files]);
});
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  notice('PDF Studio installed.');
});
function status() {
  $('#offline').textContent = !navigator.onLine
    ? 'Offline mode'
    : navigator.serviceWorker?.controller
      ? 'Offline shell ready'
      : 'On-device processing';
}
window.addEventListener('offline', status);
window.addEventListener('online', status);
status();
if ('serviceWorker' in navigator) {
  // A direct link can import a tool before the first worker takes control.
  // Replay only already-requested static JS modules so the next visit can be offline.
  let firstControl = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!firstControl) notice('New version available. Save your work and reload to update.');
    if (firstControl && navigator.serviceWorker.controller) {
      firstControl = false;
      const modules = new Set(
        performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((name) => name.startsWith(new URL('js/', ROOT).href) && name.endsWith('.js'))
      );
      Promise.allSettled([...modules].map((name) => fetch(name)));
    }
    status();
    if (navigator.serviceWorker.controller && state.files.length)
      notice('Offline files updated. Finish your work before reloading.');
  });
  registration = navigator.serviceWorker
    .register(new URL('sw.js', ROOT), { scope: ROOT.pathname, updateViaCache: 'none' })
    .catch(() => {
      $('#offline').textContent = 'Offline support unavailable';
      return null;
    });
}
route();
