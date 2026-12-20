import { store } from '../storage.js';
import { imageCanvas, toBlob, requireThat, release } from '../core.js';
export function letterheads(host, signal) {
  host.innerHTML = `<label class="field">Letterhead image<input type="file" accept="image/png,image/jpeg,image/webp"></label>
 <div class="of-preview"></div><label class="field">Name<input type="text" maxlength="60" placeholder="Office header"></label>
 <button data-letter="save">Save new letterhead</button>
 <label class="field">Letterhead library<select></select></label>
 <div class="row"><button data-letter="load">Use saved</button><button data-letter="delete">Delete</button></div>
 <p class="note">Only Save new stores an image. Saved letterheads are unencrypted in this browser. Use the protected seal library for signatures.</p><small role="status"></small>`;
  const q = (s) => host.querySelector(s),
    name = q('[type=text]'),
    list = q('select'),
    msg = q('small'),
    input = q('[type=file]');
  const bucket = 'letterheads';
  let image,
    token = 0;
  function use(c, label) {
    release(image);
    image = c;
    q('.of-preview').replaceChildren(c);
    name.value = label.slice(0, 60);
    msg.textContent = 'Ready · ' + label;
  }
  const safe = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  async function refresh() {
    const keys = await store(bucket, 'getAllKeys');
    list.replaceChildren(...keys.map((k) => new Option(k, k)));
    if (!keys.length) list.add(new Option('No saved letterheads', ''));
  }
  input.onchange = safe(async () => {
    const file = input.files[0];
    if (!file) return;
    const id = ++token;
    release(image);
    image = null;
    input.value = '';
    const c = await imageCanvas(file);
    if (signal.aborted || token !== id) return release(c);
    use(c, file.name.replace(/\.[^.]+$/, ''));
  });
  q('[data-letter=save]').onclick = safe(async () => {
    const label = name.value.trim();
    requireThat(label && image, 'Choose an image and enter a name.');
    requireThat(
      !(await store(bucket, 'get', label)),
      'Use a different name or delete the existing copy.'
    );
    await store(bucket, 'put', label, await toBlob(image));
    await refresh();
    list.value = label;
    msg.textContent = 'Saved on this device.';
  });
  q('[data-letter=load]').onclick = safe(async () => {
    const id = ++token;
    const label = list.value,
      blob = await store(bucket, 'get', label);
    requireThat(blob, 'Select a saved image.');
    const c = await imageCanvas(new File([blob], 'header.png', { type: 'image/png' }));
    if (signal.aborted || token !== id) return release(c);
    use(c, label);
  });
  q('[data-letter=delete]').onclick = safe(async () => {
    if (list.value && confirm('Delete this saved letterhead?')) {
      await store(bucket, 'delete', list.value);
      await refresh();
      msg.textContent = 'Saved copy deleted.';
    }
  });
  safe(refresh)();
  signal.addEventListener(
    'abort',
    () => {
      release(image);
      image = null;
    },
    { once: true }
  );
  return () => image;
}
