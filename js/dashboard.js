import { LOCAL } from './core.js';
import { allTools } from './catalog.js';
const root = document.documentElement;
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
export function dashboard(main) {
  const box = document.createElement('section'),
    counts = LOCAL.get('usage', {});
  const most = allTools
    .filter((t) => counts[t.id])
    .sort((a, b) => counts[b.id] - counts[a.id])
    .slice(0, 4);
  box.className = 'pro-dash';
  box.innerHTML = `<div class="row"><strong>Professional Edition</strong>${most.length ? '<small>' + (ml ? 'പതിവായി ഉപയോഗിക്കുന്നത്' : 'Most used') + '</small>' : ''}
 ${most.map((t) => '<a href="#tool/' + t.id + '">' + title(t) + '</a>').join('')}</div>
 <details><summary>${ml ? 'ഡാഷ്ബോർഡ് ക്രമീകരണം' : 'Dashboard settings'} · English / മലയാളം</summary>
 <div class="row"><label>Navigation & tools <select id="lang"><option value="en">English</option><option value="ml">മലയാളം</option></select></label>
 <label>Accent <input type="color" id="custom" value="#6244df"></label><button id="standard">Default color</button></div>
 </details>`;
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
}
