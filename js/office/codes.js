import { lib, requireThat, toBlob, download } from '../core.js';
export async function codeCanvas(kind, value) {
  const text = value.trim(),
    canvas = document.createElement('canvas');
  requireThat(text, 'Enter the text to encode.');
  if (kind === 'qr') {
    requireThat(new TextEncoder().encode(text).length <= 700, 'Use at most 700 UTF-8 bytes.');
    const { qrcode } = await import('../../lib/office/qrcode.js');
    qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));
    const code = qrcode(0, 'M');
    code.addData(text, 'Byte');
    code.make();
    const n = code.getModuleCount(),
      scale = Math.ceil(800 / (n + 8));
    canvas.width = canvas.height = (n + 8) * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (code.isDark(y, x)) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
  } else {
    requireThat(
      /^[ -~]{1,48}$/.test(text),
      'Code 128 accepts 1–48 printable English letters, digits or symbols.'
    );
    const barcode = await lib('office/JsBarcode.code128.min.js', 'JsBarcode');
    barcode(canvas, text, {
      format: 'CODE128',
      width: 4,
      height: 220,
      margin: 44,
      fontSize: 39,
      textMargin: 12,
      background: '#ffffff',
    });
  }
  return canvas;
}
export function codePreview(host, kind, value, signal) {
  let token = 0,
    timer;
  host.innerHTML =
    '<div class="of-preview"></div><p class="note" role="status"></p><button type="button">Save PNG</button>';
  const btn = host.querySelector('button'),
    panel = host.firstElementChild,
    msg = host.querySelector('p');
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  return () => {
    clearTimeout(timer);
    const id = ++token;
    btn.disabled = true;
    panel.replaceChildren();
    msg.textContent = '';
    if (host.hidden) return;
    const mode = kind.value,
      text = value.value;
    timer = setTimeout(async () => {
      try {
        const c = await codeCanvas(mode, text);
        if (id !== token || signal.aborted) return;
        panel.append(c);
        btn.disabled = false;
        msg.textContent =
          'Includes a white border. Test the saved PDF with a scanner before distribution.';
        btn.onclick = async () => download({ name: mode + '.png', blob: await toBlob(c) });
      } catch (e) {
        if (id === token) msg.textContent = e.message;
      }
    }, 140);
  };
}
