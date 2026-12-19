import { LIMIT, url } from '../core.js';

let style;
export function loadStyles() {
  if (!style)
    style = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url('css/editor.css');
      link.onload = resolve;
      link.onerror = () => {
        style = null;
        link.remove();
        reject(Error('Open Edit PDF online once to cache the editor.'));
      };
      document.head.append(link);
    });
  return style;
}

export function connect(signal) {
  const worker = new Worker(new URL('./engine.js', import.meta.url), {
    type: 'module',
    name: 'PDF Studio editor',
  });
  let sequence = 0,
    closed = false;
  const pending = new Map();
  function close(reason) {
    worker.terminate();
    closed = true;
    for (const item of pending.values()) item.reject(reason);
    pending.clear();
  }
  signal.addEventListener('abort', () => close(signal.reason), { once: true });
  worker.onerror = () =>
    close(Error('The local PDF editor could not start. Reconnect and reload the app.'));
  worker.onmessage = ({ data: { id, result, error } }) => {
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id);
    if (error) item.reject(Error(error));
    else item.resolve(result);
  };
  return function request(type, data) {
    return new Promise((resolve, reject) => {
      if (closed) throw Error('Reopen the editor to continue.');
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, type, limits: LIMIT, ...data }, data.file ? [data.file] : []);
    });
  };
}
