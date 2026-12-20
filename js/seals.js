import { store } from './storage.js';
import { toBlob, requireThat, release } from './core.js';
import { readImage, cleanImage } from './editor/advanced.js';

async function keyFor(password, salt) {
  requireThat(password.length >= 10, 'Enter at least 10 characters.');
  const raw = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export function sealPanel(extra, signal) {
  extra.innerHTML = `<div class="seal-panel">
 <label class="field">Signature or seal image<input type="file" accept=".jpg,.jpeg,.png,.webp"></label>
 <label class="field check"><span>Remove light background</span><input type="checkbox" checked></label>
 <canvas class="seal-pad" width="650" height="240" aria-label="Draw a signature or preview a seal"></canvas>
 <div class="row"><button data-seal="clear">Clear / Draw</button></div>
 <p class="note">Draw above or load an image. Tap the PDF to place a copy. Undo to reposition.</p>
 <details><summary>Private signature & seal library</summary>
 <label class="field">Saved on this browser<select></select></label>
 <label class="field">Name<input type="text" maxlength="55" placeholder="Blue seal"></label>
 <label class="field">Passphrase<input type="password" autocomplete="new-password" placeholder="At least 10 characters"></label>
 <p class="note">AES-256-GCM protects saved images. Names are visible. A lost passphrase cannot be recovered.</p>
 <div class="row"><button data-seal="save">Save new</button><button data-seal="load">Unlock</button><button data-seal="delete">Delete</button></div></details>
 <p role="status"></p></div>`;
  const get = (s) => extra.querySelector(s),
    pad = get('canvas'),
    ctx = pad.getContext('2d'),
    msg = get('[role=status]'),
    list = get('select'),
    name = get('[type=text]'),
    pass = get('[type=password]'),
    bg = get('[type=checkbox]'),
    file = get('[type=file]');
  let source,
    image,
    drag,
    drawn = false;
  const draw = () => {
    ctx.clearRect(0, 0, pad.width, pad.height);
    if (!source) return;
    image = document.createElement('canvas');
    cleanImage(source, image, bg.checked, 222, false);
    const k = Math.min(pad.width / image.width, pad.height / image.height);
    ctx.drawImage(
      image,
      (pad.width - k * image.width) / 2,
      (pad.height - k * image.height) / 2,
      k * image.width,
      k * image.height
    );
  };
  const reset = () => {
    release(source);
    source = image = null;
    drawn = false;
    file.value = '';
    draw();
    msg.textContent = 'Draw your signature here.';
  };
  const active = () => image || (drawn ? pad : null);
  bg.onchange = () => {
    if (source) draw();
  };
  const safe = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      msg.textContent = e.message || 'This action failed.';
    }
  };
  const loadImage = async (f) => {
    const c = await readImage(f, 1500000);
    if (signal.aborted) {
      release(c);
      return;
    }
    reset();
    source = c;
    draw();
    msg.textContent = 'Ready to place.';
  };
  file.onchange = safe(async () => {
    if (file.files[0]) await loadImage(file.files[0]);
  });
  get('[data-seal=clear]').onclick = reset;
  const point = (e) => {
    const r = pad.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * pad.width) / r.width,
      ((e.clientY - r.top) * pad.height) / r.height,
    ];
  };
  pad.onpointerdown = (e) => {
    if (source || drag || !e.isPrimary) return;
    pad.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, prior: ctx.getImageData(0, 0, pad.width, pad.height), drawn };
    ctx.beginPath();
    ctx.strokeStyle = '#103378';
    ctx.lineWidth = 4;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.moveTo(...point(e));
  };
  pad.onpointermove = (e) => {
    if (e.pointerId === drag?.id) {
      ctx.lineTo(...point(e));
      ctx.stroke();
      drawn = true;
    }
  };
  pad.onpointerup = (e) => {
    if (e.pointerId === drag?.id) {
      pad.onpointermove(e);
      drag = null;
      msg.textContent = 'Ready to place.';
    }
  };
  pad.onpointercancel = pad.onlostpointercapture = (e) => {
    if (e.pointerId === drag?.id) {
      ctx.putImageData(drag.prior, 0, 0);
      drawn = drag.drawn;
      drag = null;
    }
  };
  const refresh = async () => {
    const keys = await store('seals', 'getAllKeys');
    list.replaceChildren(...keys.map((k) => new Option(k, k)));
    if (!keys.length) list.add(new Option('No saved images', ''));
  };
  get('[data-seal=save]').onclick = safe(async () => {
    const label = name.value.trim(),
      c = active();
    requireThat(label && c, 'Enter a name and draw or load an image.');
    requireThat(!(await store('seals', 'get', label)), 'Use another name or delete the old entry.');
    const salt = random(16),
      iv = random(12),
      key = await keyFor(pass.value, salt);
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      await (await toBlob(c)).arrayBuffer()
    );
    await store('seals', 'put', label, { data, salt, iv });
    pass.value = '';
    await refresh();
    list.value = label;
    msg.textContent = 'Encrypted image saved in this browser.';
  });
  get('[data-seal=load]').onclick = safe(async () => {
    const record = await store('seals', 'get', list.value);
    requireThat(record, 'Choose a saved image.');
    const key = await keyFor(pass.value, record.salt);
    pass.value = '';
    let data;
    try {
      data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, key, record.data);
    } catch {
      throw Error('Cannot unlock. Check the passphrase.');
    }
    bg.checked = false;
    await loadImage(new File([data], 'seal.png', { type: 'image/png' }));
  });
  get('[data-seal=delete]').onclick = safe(async () => {
    if (list.value && confirm('Delete this saved signature or seal?')) {
      await store('seals', 'delete', list.value);
      await refresh();
      msg.textContent = 'Saved copy deleted.';
    }
  });
  signal.addEventListener(
    'abort',
    () => {
      pass.value = '';
      release(source);
    },
    { once: true }
  );
  safe(refresh)();
  // Each placement keeps the image as it looked at that moment.
  let cached = null;
  return () => {
    const asset = active();
    if (!asset) return null;
    if (asset !== pad) return asset;
    if (cached && cached.snapshot === pad.toDataURL()) return cached.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = pad.width;
    canvas.height = pad.height;
    canvas.getContext('2d').drawImage(pad, 0, 0);
    cached = { canvas, snapshot: pad.toDataURL() };
    return canvas;
  };
}
