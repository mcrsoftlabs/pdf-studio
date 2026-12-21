import { url, requireThat } from '../core.js';

// Local fonts are kept in memory unless explicitly saved to IndexedDB.
// Internal names are generated here, never interpolated from file metadata.
const latin = new Map([
  ['Helvetica', 'Arial, sans-serif'],
  ['Times', '"Times New Roman", serif'],
  ['Courier', '"Courier New", monospace'],
]);
const bundled = new Map([
  ['Anek Malayalam', ['AnekMalayalam-400.ttf', 'AnekMalayalam-700.ttf']],
  ['Meera', ['Meera-Regular.ttf']],
  ['Manjari', ['Manjari-400.woff2', 'Manjari-700.woff2']],
  ['Noto Sans Malayalam', ['NotoSansMalayalam-Regular.ttf']],
  ['Noto Serif Malayalam', ['NotoSerifMalayalam-400.woff2', 'NotoSerifMalayalam-700.woff2']],
]);
const device = new Map([
  ['Amasis MT', ['Amasis MT', 'Amasis MT Regular', 'AmasisMT', 'AmasisMT-Regular']],
  [
    'Amasis MT Pro',
    [
      'Amasis MT Pro',
      'Amasis MT Pro Regular',
      'AmasisMTPro',
      'AmasisMTPro-Regular',
      'AmasisMTPro-RegularMT',
    ],
  ],
]);
const aliases = new Map(
  [...bundled.keys(), ...device.keys()].map((key, i) => [key, 'PDFStudioEditor' + i])
);
const localFiles = new Map();
const pending = new Map();
const comparable = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export const malayalam = (s) => /[\u0d00-\u0d7f]/.test(s);
export const standard = (face) => latin.has(face);
export const isBundled = (face) => bundled.has(face);
export function detectedFace(word) {
  const family = comparable((word.fontName || '').replace(/^[A-Z]{6}\+/, ''));
  const builtIn = [...bundled.keys()].find((f) => family.startsWith(comparable(f)));
  if (builtIn) return builtIn;
  const base = (s) => comparable(s).replace(/(regular|bold|italic|oblique|medium|psmt|mt)+$/, '');
  for (const [key, name] of localFiles) {
    if (family && base(name) === base(family)) return key;
  }
  const match = [...device.keys()]
    .sort((a, b) => b.length - a.length)
    .find((f) => family && family.startsWith(comparable(f)));
  if (match) return match;
  if (malayalam(word.text))
    return /serif(?!.*sans)|rachana|anjali/.test(family) && !family.includes('sans')
      ? 'Noto Serif Malayalam'
      : 'Meera';
  if (/times|garamond|baskerville|cambria|amasis|georgia|palatino/.test(family)) return 'Times';
  if (/courier|mono|consolas/.test(family)) return 'Courier';
  return word.face;
}
export function familyOf(key) {
  const named = aliases.get(key);
  const fallback = key === 'Noto Serif Malayalam' ? 'Georgia, serif' : 'Arial, sans-serif';
  const base = named ? '"' + named + '", ' + fallback : latin.get(key) || fallback;
  const comma = base.indexOf(',');
  if (bundled.has(key)) return base;
  return (
    base.slice(0, comma) + ', "' + aliases.get('Noto Sans Malayalam') + '"' + base.slice(comma)
  );
}
export function fontString(o) {
  return (o.italic ? 'italic ' : '') + (o.bold ? 'bold ' : '') + o.size + 'px ' + familyOf(o.face);
}
async function loadOne(key, weight) {
  const name = aliases.get(key);
  const files = bundled.get(key);
  const src = files
    ? 'url("' + url('fonts/' + files[weight === 700 ? 1 : 0]) + '")'
    : device
        .get(key)
        .map((s) => 'local("' + s + '")')
        .join(', ');
  const face = await new FontFace(name, src, { weight: String(weight) }).load();
  document.fonts.add(face);
  return face;
}
function ensureFace(key, bold) {
  if (standard(key) || localFiles.has(key)) return Promise.resolve();
  const weight = bold && bundled.get(key)?.[1] ? 700 : 400;
  const id = key + '-' + weight;
  if (!pending.has(id))
    pending.set(
      id,
      loadOne(key, weight).catch(() => {
        pending.delete(id);
        throw Error(
          device.has(key)
            ? key +
                ' is unavailable. Use Add font to open your own font file, or select another typeface.'
            : 'Open Edit PDF online once to load ' + key + '.'
        );
      })
    );
  return pending.get(id);
}
export async function prepareFont(face, bold, text) {
  await ensureFace(face, bold);
  if (malayalam(text) && !isBundled(face)) await ensureFace('Noto Sans Malayalam', false);
}
export function warmFonts() {
  return Promise.allSettled(
    [...bundled.keys()].flatMap((key) => bundled.get(key).map((_, i) => ensureFace(key, i === 1)))
  );
}
// Never store document data here. A font is persisted only by an explicit click.
const filesByKey = new Map(),
  remembered = new Set();
async function fontStore(action, file) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('pdfstudio.fonts.' + url(''), 1);
    req.onupgradeneeded = () => req.result.createObjectStore('fonts', { keyPath: 'name' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('fonts', action === 'load' ? 'readonly' : 'readwrite'),
        store = tx.objectStore('fonts');
      const req =
        action === 'load'
          ? store.getAll()
          : action === 'save'
            ? store.put(file)
            : store.delete(file.name);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
let initialized;
export function restoreFonts() {
  return (initialized ??= (async () => {
    try {
      for (const file of await fontStore('load')) {
        try {
          await addFile(file);
          remembered.add(file.name);
        } catch {}
      }
    } catch {} // Private browsing or storage disabled: tab-only imports still work.
  })());
}
let serial = 0,
  bytes = 0;
async function addFile(file) {
  requireThat(/\.(ttf|otf|woff2?)$/i.test(file.name), 'Choose a TTF, OTF, WOFF or WOFF2 font.');
  requireThat(
    file.size <= 12 * 1048576 && bytes + file.size <= 32 * 1048576,
    'Choose a smaller font or reload the app to clear added fonts.'
  );
  for (const [id, prior] of filesByKey) {
    if (prior.name === file.name) {
      requireThat(
        prior.size === file.size && prior.lastModified === file.lastModified,
        'A different font has this filename. Rename the file before adding it.'
      );
      return id;
    }
  }
  const key = 'font-' + ++serial;
  const alias = 'PDFStudioCustom' + serial;
  const face = await new FontFace(alias, await file.arrayBuffer()).load();
  document.fonts.add(face);
  bytes += file.size;
  aliases.set(key, alias);
  filesByKey.set(key, file);
  localFiles.set(key, file.name.replace(/\.[^.]+$/, ''));
  return key;
}
export function fontControls(el, signal) {
  const field = el('#ed-font'),
    content = el('#ed-content'),
    bold = el('#ed-bold'),
    italic = el('#ed-italic');
  const file = el('#ed-local-font'),
    button = el('#ed-browse-font'),
    status = el('#ed-font-status');
  const apply = el('.ed-popup [type=submit]'),
    source = el('#ed-source'),
    group = el('#ed-custom-fonts');
  let version = 0,
    detected = '',
    automatic = true;
  function addOption(name, key) {
    if ([...group.children].some((o) => o.value === key)) return;
    group.hidden = false;
    group.append(new Option(name, key));
  }
  for (const [key, name] of localFiles) addOption(name, key);
  const keep = el('#ed-keep');
  function updateKeep() {
    const f = filesByKey.get(field.value);
    keep.hidden = !f;
    if (f) keep.textContent = remembered.has(f.name) ? 'Forget saved font' : 'Save font on device';
  }
  keep.onclick = async () => {
    const f = filesByKey.get(field.value);
    if (!f) return;
    const remove = remembered.has(f.name);
    keep.disabled = true;
    try {
      await fontStore(remove ? 'remove' : 'save', f);
      if (remove) remembered.delete(f.name);
      else remembered.add(f.name);
      updateKeep();
      await preview();
    } catch {
      status.textContent = 'Storage unavailable. This font works for this tab.';
    } finally {
      keep.disabled = false;
    }
  };
  async function preview() {
    updateKeep();
    const v = ++version;
    const key = field.value;
    const hasML = malayalam(content.value);
    source.textContent = detected
      ? detected + ' · Replacement font: ' + field.selectedOptions[0].text
      : '';
    content.style.fontFamily = familyOf(key);
    content.style.fontWeight = bold.checked ? '700' : '400';
    content.style.fontStyle = italic.checked ? 'italic' : 'normal';
    status.dataset.error = 'false';
    status.textContent = '';
    apply.disabled = true;
    try {
      await prepareFont(key, bold.checked, content.value);
      if (v !== version || signal.aborted) return;
      status.textContent =
        hasML && !isBundled(key)
          ? 'Missing Malayalam glyphs use Noto Sans Malayalam.'
          : device.has(key)
            ? 'Using the font installed on this device.'
            : localFiles.has(key)
              ? remembered.has(filesByKey.get(key).name)
                ? 'Saved in this browser.'
                : 'Available in this tab only.'
              : '';
      if (isBundled(key)) status.textContent = 'Searchable Malayalam · Font embedded on save.';
      else if (!standard(key)) {
        status.textContent = (
          status.textContent + ' This text saves as an image and cannot be searched.'
        ).trim();
      }
      apply.disabled = false;
    } catch (e) {
      if (v !== version || signal.aborted) return;
      status.dataset.error = 'true';
      status.textContent = e.message;
    }
  }
  function typing() {
    if (automatic && malayalam(content.value) && standard(field.value)) field.value = 'Meera';
    preview();
  }
  content.oninput = typing;
  field.onchange = () => {
    automatic = false;
    preview();
  };
  bold.onchange = italic.onchange = preview;
  button.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    file.value = '';
    const v = ++version;
    apply.disabled = true;
    button.disabled = true;
    try {
      const key = await addFile(f);
      if (signal.aborted) return;
      addOption(localFiles.get(key), key);
      if (v !== version) return;
      field.value = key;
      automatic = false;
      preview();
    } catch (e) {
      if (v !== version) return;
      await preview();
      status.dataset.error = 'true';
      status.textContent =
        e.name === 'SyntaxError' ? 'The browser could not load this font file.' : e.message;
    } finally {
      button.disabled = false;
    }
  };
  return (style, info) => {
    detected = info;
    automatic = standard(style.face);
    field.value = style.face;
    if (!field.value) field.value = 'Helvetica';
    typing();
  };
}
