import { LOCAL } from './core.js';
import { store } from './storage.js';
import { allTools } from './catalog.js';
const ids = allTools.map((t) => t.id),
  root = document.documentElement;
const defaults = {
  theme: 'system',
  accent: 'violet',
  layout: 'grid',
  language: 'en',
  custom: '',
  order: [],
  favorites: [],
};
const names = {
  studio: 'PDF വായിക്കുക',
  compress: 'PDF വലുപ്പം കുറയ്ക്കുക',
  'resize-image': 'ചിത്രത്തിന്റെ വലുപ്പം മാറ്റുക',
  organize: 'പേജുകൾ ക്രമീകരിക്കുക',
  merge: 'PDF ചേർക്കുക',
  split: 'PDF വിഭജിക്കുക',
  rotate: 'പേജ് തിരിക്കുക',
  edit: 'PDF തിരുത്തുക',
  cleanup: 'ശൂന്യവും ആവർത്തിക്കുന്നതുമായ പേജുകൾ',
  repair: 'PDF നന്നാക്കുക',
  'page-numbers': 'പേജ് നമ്പർ ചേർക്കുക',
  'resize-a4': 'A4 വലുപ്പത്തിലാക്കുക',
  scan: 'രേഖ സ്കാൻ ചെയ്യുക',
  sign: 'ഒപ്പും സീലും',
  watermark: 'വാട്ടർമാർക്ക്',
  crop: 'പേജ് മുറിക്കുക',
  forms: 'ഫോമുകൾ',
  protect: 'പാസ്‌വേഡ് നൽകുക',
  unlock: 'ലോക്ക് തുറക്കുക',
  redact: 'വിവരങ്ങൾ മറയ്ക്കുക',
  metadata: 'രേഖയുടെ വിവരങ്ങൾ',
  'signature-check': 'ഒപ്പ് പരിശോധിക്കുക',
  flatten: 'PDF ഒറ്റ ലെയറാക്കുക',
  'extract-images': 'ചിത്രങ്ങൾ എടുക്കുക',
  batch: 'ഒന്നിച്ച് പരിവർത്തനം',
  office: 'ഓഫീസ് ഉപകരണങ്ങൾ',
  ocr: 'അക്ഷരങ്ങൾ തിരിച്ചറിയുക',
  compare: 'താരതമ്യം ചെയ്യുക',
  translate: 'വിവർത്തനം ചെയ്യുക',
  summarize: 'സംഗ്രഹം',
  nup: 'ഒരു ഷീറ്റിൽ പല പേജുകൾ',
  booklet: 'പുസ്തകരൂപത്തിൽ അച്ചടിക്കുക',
  All: 'എല്ലാം',
  Favorites: 'പ്രിയപ്പെട്ടവ',
  Organize: 'ക്രമീകരണം',
  Optimize: 'മെച്ചപ്പെടുത്തുക',
  Edit: 'തിരുത്തൽ',
  Security: 'സുരക്ഷ',
  Intelligence: 'ബുദ്ധിസഹായി',
  'Convert to PDF': 'PDF ആക്കുക',
  'Convert from PDF': 'PDF മാറ്റുക',
  Office: 'ഓഫീസ്',
};
export const ml = LOCAL.get('language', 'en') === 'ml';
export const title = (t) => (ml ? names[t.id] || t.name.replace(' to ', ' → ') : t.name);
export const category = (c) => (ml ? names[c] || c : c);
function color(value) {
  for (const [key, v] of Object.entries({
    accent: value,
    hover: 'color-mix(in srgb,var(--accent),black 20%)',
    soft: 'color-mix(in srgb,var(--accent),white 88%)',
  }))
    root.style.setProperty('--' + key, value ? v : '');
}
color(LOCAL.get('custom', ''));
if (ml) {
  root.lang = 'ml';
  document
    .querySelectorAll('header nav a')
    .forEach(
      (a, i) =>
        (a.textContent =
          ['എല്ലാ ടൂളുകളും', 'സ്റ്റുഡിയോ', 'വർക്ക്ഫ്ലോകൾ', 'AI ക്രമീകരണം', 'വിവരങ്ങൾ'][i] ||
          a.textContent)
    );
}
export function ordered() {
  const order = LOCAL.get('order', []);
  return [...new Set([...order, ...ids])]
    .map((id) => allTools.find((t) => t.id === id))
    .filter(Boolean);
}
export function arrange(cards, render) {
  let from;
  for (const card of cards.querySelectorAll('article')) {
    const id = card.querySelector('button').dataset.id;
    card.draggable = true;
    card.ondragstart = (e) => {
      from = id;
      e.dataTransfer.setData('text/plain', id);
    };
    card.ondragend = () => (from = null);
    card.ondragover = (e) => {
      if (from) e.preventDefault();
    };
    card.ondrop = (e) => {
      if (!from || id === from) return;
      e.preventDefault();
      const order = ordered().map((t) => t.id),
        to = order.indexOf(id);
      order.splice(order.indexOf(from), 1);
      order.splice(to, 0, from);
      from = null;
      LOCAL.set('order', order);
      render();
    };
  }
}
let queue = Promise.resolve();
const seen = new WeakSet();
function recent(fn) {
  queue = queue
    .then(fn)
    .catch(() => window.alert('Recent document storage unavailable. Check site storage.'));
  return queue;
}
export function remember(file) {
  if (
    !file ||
    seen.has(file) ||
    !LOCAL.get('recent', false) ||
    file.size > 16 * 1024 ** 2 ||
    !file.name.toLowerCase().endsWith('.pdf')
  )
    return;
  seen.add(file);
  recent(async () => {
    const id = JSON.stringify([file.name, file.size, file.lastModified]);
    await store('recent', 'put', id, { file, id, time: Date.now() });
    for (const row of (await entries()).slice(5)) await store('recent', 'delete', row.id);
  });
}
const entries = async () => (await store('recent', 'getAll')).sort((a, b) => b.time - a.time);
function change(values) {
  const enums = {
    theme: ['light', 'dark', 'system'],
    accent: ['violet', 'green', 'blue', 'rose'],
    language: ['en', 'ml'],
    layout: ['grid', 'list'],
  };
  for (const k of Object.keys(defaults)) {
    const v = values[k];
    if (
      !(enums[k]
        ? enums[k].includes(v)
        : k === 'custom'
          ? typeof v === 'string' && /^(#[a-f0-9]{6})?$/i.test(v)
          : Array.isArray(v) && v.length <= ids.length && v.every((i) => ids.includes(i)))
    )
      throw Error('Invalid settings');
  }
  for (const k of Object.keys(defaults)) LOCAL.set(k, values[k]);
  location.reload();
}
export function dashboard(main, open, refresh) {
  const box = document.createElement('section'),
    counts = LOCAL.get('usage', {});
  const most = allTools
    .filter((t) => counts[t.id])
    .sort((a, b) => counts[b.id] - counts[a.id])
    .slice(0, 4);
  box.className = 'pro-dash';
  box.innerHTML = `<div class="row"><strong>Professional Edition</strong>${most.length ? '<small>' + (ml ? 'പതിവായി ഉപയോഗിക്കുന്നത്' : 'Most used') + '</small>' : ''}
 ${most.map((t) => '<a href="#tool/' + t.id + '">' + title(t) + '</a>').join('')}</div>
 <div class="recent-list row"></div>
 <details><summary>${ml ? 'ഡാഷ്ബോർഡ് ക്രമീകരണം' : 'Dashboard settings'} · English / മലയാളം</summary>
 <div class="row"><label>Navigation & tools <select id="lang"><option value="en">English</option><option value="ml">മലയാളം</option></select></label>
 <label>Accent <input type="color" id="custom" value="#6244df"></label><button id="standard">Default color</button></div>
 <p>Drag cards to reorder or move a tool to the top.</p>
 <div class="row"><select aria-label="Tool to move">${ordered()
   .map((t) => '<option value="' + t.id + '">' + title(t) + '</option>')
   .join('')}</select><button id="first-tool">Move to top</button></div>
 <p><label><input type="checkbox" id="history-files"> Recent documents · Store up to five unencrypted PDF copies in this browser (first file, up to 16 MB each). Disabling clears them.</label></p>
 <p>Back up appearance, language, favorites and tool order. Documents and workflows are excluded.</p>
 <div class="row"><button id="backup-ui">Export settings</button><button id="restore-ui">Restore settings</button><input hidden type="file" accept=".json"><button id="reset-ui">Reset dashboard</button></div></details>`;
  main.querySelector('.hero').after(box);
  const q = (s) => box.querySelector(s);
  if (ml) {
    main.querySelector('#catalog-title').firstChild.nodeValue = 'എല്ലാ ടൂളുകളും ';
    main.querySelector('.hero h1').textContent = 'PDF ഉപകരണങ്ങൾ';
    main.querySelector('.hero p').textContent =
      'ബ്രൗസറിൽ തന്നെ രേഖകൾ മാറ്റാനും ഒപ്പിടാനും തിരുത്താനും കഴിയും.';
    main.querySelector('.hero .row span').textContent = 'അല്ലെങ്കിൽ ഫയൽ ഇവിടെ ഇടുക';
    main.querySelector('.search input').placeholder = 'ടൂൾ തിരയുക';
  }
  q('#lang').value = ml ? 'ml' : 'en';
  q('#lang').onchange = (e) => {
    LOCAL.set('language', e.target.value);
    location.reload();
  };
  q('#custom').value = LOCAL.get('custom', '') || '#6244df';
  q('#custom').oninput = (e) => {
    LOCAL.set('custom', e.target.value);
    color(e.target.value);
  };
  q('#standard').onclick = () => {
    LOCAL.set('custom', '');
    color('');
  };
  q('#first-tool').onclick = () => {
    const id = q('select[aria-label]').value;
    LOCAL.set('order', [
      id,
      ...ordered()
        .map((t) => t.id)
        .filter((i) => i !== id),
    ]);
    refresh();
  };
  const history = q('#history-files');
  history.checked = LOCAL.get('recent', false);
  history.onchange = () => {
    LOCAL.set('recent', history.checked);
    if (!history.checked) recent(() => store('recent', 'clear'));
    q('.recent-list').replaceChildren();
  };
  if (history.checked)
    recent(async () => {
      for (const row of await entries()) {
        if (!history.checked) return;
        const b = document.createElement('button'),
          del = document.createElement('button');
        b.textContent = row.file.name;
        b.onclick = () => {
          seen.add(row.file);
          open([row.file]);
        };
        del.textContent = '×';
        del.setAttribute('aria-label', 'Forget ' + row.file.name);
        del.onclick = () =>
          recent(async () => {
            await store('recent', 'delete', row.id);
            b.remove();
            del.remove();
          });
        q('.recent-list').append(b, del);
      }
    });
  q('#backup-ui').onclick = () => {
    const prefs = Object.fromEntries(
      Object.entries(defaults).map(([k, v]) => [k, LOCAL.get(k, v)])
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(prefs, null, 2)], { type: 'application/json' })
    );
    a.download = 'PDF-Studio-settings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  const input = q('input[type=file]');
  q('#restore-ui').onclick = () => input.click();
  input.onchange = async () => {
    try {
      if (input.files[0].size > 65536) throw Error();
      change(JSON.parse(await input.files[0].text()));
    } catch {
      alert('Choose a valid PDF Studio settings backup.');
    }
  };
  q('#reset-ui').onclick = () => {
    if (
      confirm(
        'Reset dashboard preferences and tool counts? Recent documents are managed separately.'
      )
    ) {
      LOCAL.set('usage', {});
      change(defaults);
    }
  };
}
