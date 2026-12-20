import { store } from '../storage.js';
import { today } from '../fields.js';
import { download, esc, requireThat } from '../core.js';
const keys = ['date', 'number', 'reference', 'recipient', 'subject', 'method', 'remarks'];
const labels = [
  'Date',
  'Dispatch number',
  'File number',
  'Recipient',
  'Subject',
  'Sent via',
  'Remarks',
];
const bucket = 'dispatch-v1';
const csvCell = (value) => {
  const s = String(value ?? '');
  return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
};
export function dispatch(host, signal, reference = () => '') {
  const open = document.createElement('button');
  open.type = 'button';
  open.textContent = 'Dispatch register';
  open.className = 'of-register';
  const dlg = document.createElement('dialog');
  dlg.className = 'of-dialog';
  host.append(open);
  document.body.append(dlg);
  dlg.innerHTML = `<div class="spread"><h2>Dispatch register</h2><button data-close>Close</button></div>
 <p class="note">Entries are stored unencrypted in this browser. No PDFs are stored or sent. Avoid shared devices. Export a backup before clearing site data.</p>
 <form class="of-fields">${labels.map((label, i) => `<label class="field">${label}<input name="${keys[i]}" type="${i ? 'text' : 'date'}" maxlength="${i === 4 || i === 6 ? 500 : 140}" ${[0, 1, 3, 4].includes(i) ? 'required' : ''}></label>`).join('')}
 <div class="row"><button class="primary" type="submit">Save entry</button><button type="button" data-reset>New</button></div></form>
 <p role="status"></p><div class="row"><input aria-label="Search register" type="search" placeholder="Search entries"><button data-export>Export CSV</button></div><div class="of-entries"></div>`;
  const q = (s) => dlg.querySelector(s),
    form = q('form'),
    input = (k) => form.elements.namedItem(k),
    search = q('[type=search]'),
    msg = q('[role=status]');
  let rows = [],
    id = null,
    dirty = false;
  const safe = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  const leave = () => !dirty || confirm('Discard unsaved entry?');
  function edit(r = {}) {
    id = r.id || null;
    for (const k of keys)
      input(k).value = r[k] ?? (k === 'date' ? today() : k === 'reference' ? reference() : '');
    q('[type=submit]').textContent = id ? 'Update entry' : 'Save entry';
    dirty = false;
    dlg.scrollTop = 0;
  }
  function show() {
    const filter = search.value.toLowerCase().trim(),
      body = q('.of-entries');
    body.replaceChildren();
    for (const r of rows) {
      if (!keys.some((k) => r[k].toLowerCase().includes(filter))) continue;
      const node = document.createElement('article');
      node.innerHTML = `<strong>${esc(r.number)} · ${esc(r.date)}</strong><p>${esc(r.recipient)} · ${esc(r.subject)}</p><small>${[r.reference, r.method, r.remarks].filter(Boolean).map(esc).join(' · ')}</small><div class="row"><button>Edit</button><button>Delete</button></div>`;
      const [change, remove] = node.querySelectorAll('button');
      change.onclick = () => {
        if (leave()) edit(r);
      };
      remove.onclick = safe(async () => {
        if (!confirm('Delete dispatch ' + r.number + '?')) return;
        await store(bucket, 'delete', r.id);
        if (id === r.id) edit();
        await refresh();
        msg.textContent = 'Entry removed.';
      });
      body.append(node);
    }
    if (!body.children.length) body.textContent = 'No entries found.';
    q('[data-export]').disabled = !rows.length;
  }
  async function refresh() {
    rows = (await store(bucket, 'getAll')).sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.number.localeCompare(a.number, undefined, { numeric: true })
    );
    show();
  }
  open.onclick = safe(async () => {
    dlg.showModal();
    edit();
    msg.textContent = search.value = '';
    await refresh();
  });
  q('[data-close]').onclick = () => {
    if (leave()) dlg.close();
  };
  dlg.oncancel = (e) => {
    if (!leave()) e.preventDefault();
  };
  q('[data-reset]').onclick = () => {
    if (leave()) edit();
  };
  search.oninput = show;
  form.oninput = () => (dirty = true);
  form.onsubmit = (e) => {
    e.preventDefault();
    const submit = q('[type=submit]');
    if (submit.disabled) return;
    safe(async () => {
      const row = Object.fromEntries(keys.map((k) => [k, input(k).value.trim()]));
      requireThat(
        row.number && row.recipient && row.subject,
        'Enter a number, recipient and subject.'
      );
      row.id = id || crypto.randomUUID();
      submit.disabled = true;
      try {
        await store(bucket, 'put', row.id, row);
        edit();
        search.value = '';
        await refresh();
        msg.textContent = 'Saved on this device.';
      } finally {
        submit.disabled = false;
      }
    })();
  };
  q('[data-export]').onclick = () => {
    const csv = [labels, ...rows.map((r) => keys.map((k) => r[k]))]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n');
    download({
      name: 'dispatch-' + today() + '.csv',
      blob: new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }),
    });
  };
  signal.addEventListener('abort', () => dlg.remove(), { once: true });
}
