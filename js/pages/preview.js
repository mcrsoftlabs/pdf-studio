import { $, canvasFor, mobile, release, toBlob, url, viewPdf, errorText } from '../core.js';

let styles;
export function loadPreviewStyles() {
  if (!styles)
    styles = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url('css/previews.css');
      link.onload = resolve;
      link.onerror = () => {
        styles = null;
        link.remove();
        reject(Error('Open the preview online once to cache the stylesheet.'));
      };
      document.head.append(link);
    });
  return styles;
}

const key = ({ source, page, angle, enlarged }) => [source.id, page, angle, !!enlarged].join('/');
const thumbLimit = mobile ? 28 : 72;

// One PDF.js render at a time. The current page takes priority over small
// images. An IntersectionObserver keeps distant pages out of the render queue.
export class Preview {
  constructor(root, signal) {
    this.signal = signal;
    this.root = root;
    this.grid = $('.pv-grid', root);
    this.large = $('.pv-sheet', root);
    this.documents = new Map();
    this.cache = new Map();
    this.visible = new Map();
    this.pending = new Set();
    this.queue = Promise.resolve();
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!this.visible.has(e.target)) continue;
          e.target._inRange = e.isIntersecting;
          if (e.isIntersecting) this.pending.add(e.target);
          else {
            this.pending.delete(e.target);
            const img = $('img', e.target);
            img.removeAttribute('src');
            e.target.classList.remove('pv-loaded');
          }
        }
        this.pump();
      },
      { root: this.grid, rootMargin: '180px 0px' }
    );
    signal.addEventListener('abort', () => this.dispose(), { once: true });
  }

  async access(source, work) {
    // Serialize file additions with existing renders. Never destroy a worker
    // while it is decoding a page, and never take ownership of Studio's viewer.
    const task = this.queue.then(async () => {
      this.signal.throwIfAborted();
      if (source.borrowed) return work(source.borrowed);
      let pdf = this.documents.get(source);
      if (pdf) this.documents.delete(source);
      else {
        while (this.documents.size >= (mobile ? 2 : 3)) await this.evict();
        pdf = await viewPdf(source.file);
      }
      this.documents.set(source, pdf);
      this.signal.throwIfAborted();
      return work(pdf);
    });
    this.queue = task.catch(() => {});
    return task;
  }
  async evict() {
    const [source, pdf] = this.documents.entries().next().value;
    this.documents.delete(source);
    await pdf.destroy().catch(() => {});
  }
  count(source) {
    return this.access(source, (pdf) => pdf.numPages);
  }
  async draw(card, small) {
    return this.access(card.source, async (doc) => {
      const page = await doc.getPage(card.page);
      let canvas;
      try {
        const rotation = (page.rotate + card.angle) % 360;
        const view = page.getViewport({ scale: 1, rotation });
        const side = small ? (mobile ? 275 : 365) : mobile ? 1370 : 2000;
        const cap = small ? (mobile ? 60000 : 105000) : mobile ? 1650000 : 3500000;
        // Render the side panel close to its displayed resolution for legible
        // text. Request full resolution only when the larger view is opened.
        let scale = side / Math.max(view.width, view.height);
        if (!small && !card.enlarged) {
          const fit = Math.min(
            this.large.clientWidth / view.width,
            this.large.clientHeight / view.height
          );
          if (fit > 0) scale = Math.min(scale, fit * 2);
        }
        canvas = canvasFor(view.width, view.height, scale, cap);
        const viewport = page.getViewport({ rotation, scale: canvas.width / view.width });
        const task = page.render({
          canvasContext: canvas.getContext('2d', { alpha: false }),
          viewport,
          transform: [1, 0, 0, canvas.height / viewport.height, 0, 0],
          background: '#fff',
        });
        this.renderTask = task;
        await task.promise;
        this.signal.throwIfAborted();
        if (!small) return canvas;
        const blob = await toBlob(canvas, 'image/jpeg', 0.88);
        release(canvas);
        return blob;
      } catch (e) {
        release(canvas);
        throw e;
      } finally {
        this.renderTask = null;
        page.cleanup();
      }
    });
  }
  watch(cards) {
    this.observer.disconnect();
    this.pending.clear();
    this.visible.clear();
    const nodes = this.grid.children;
    cards.forEach((card, i) => {
      const node = nodes[i];
      this.visible.set(node, card);
      this.observer.observe(node);
    });
  }
  show(card) {
    card = { ...card, enlarged: !!this.large.closest('.pv-zoom') };
    const id = key(card);
    if (this.current === id) return;
    this.current = id;
    this.requested = card;
    release(this.canvas);
    this.canvas = null;
    this.large.textContent = 'Rendering…';
    this.pump();
  }
  async pump() {
    if (this.running || this.signal.aborted) return;
    this.running = true;
    try {
      while (!this.signal.aborted && (this.requested || this.pending.size)) {
        if (this.requested) {
          const card = this.requested;
          this.requested = null;
          try {
            const canvas = await this.draw(card, false);
            if (this.signal.aborted || this.current !== key(card)) {
              release(canvas);
              continue;
            }
            this.canvas = canvas;
            canvas.setAttribute('aria-label', card.source.file.name + ' · Page ' + card.page);
            this.large.replaceChildren(canvas);
          } catch (e) {
            if (!this.signal.aborted && this.current === key(card)) {
              this.large.textContent = errorText(e);
              this.current = null;
            }
          }
          continue;
        }
        const node = this.pending.values().next().value;
        this.pending.delete(node);
        const card = this.visible.get(node);
        if (!card || !node.isConnected) continue;
        const id = key(card);
        try {
          let src = this.cache.get(id);
          if (src) this.cache.delete(id);
          else {
            const blob = await this.draw(card, true);
            if (this.signal.aborted) break;
            src = URL.createObjectURL(blob);
          }
          this.cache.set(id, src);
          while (this.cache.size > thumbLimit) {
            const [old, value] = this.cache.entries().next().value;
            this.cache.delete(old);
            URL.revokeObjectURL(value);
          }
          if (!this.visible.has(node) || !node.isConnected || !node._inRange) continue;
          const img = $('img', node);
          img.src = src;
          node.classList.add('pv-loaded');
        } catch {
          if (this.visible.has(node)) $('.pv-placeholder', node).textContent = 'Preview unavailable';
        }
      }
    } finally {
      this.running = false;
    }
  }
  dispose() {
    this.observer.disconnect();
    this.pending.clear();
    this.visible.clear();
    this.renderTask?.cancel();
    this.queue.then(async () => {
      while (this.documents.size) await this.evict();
    });
    for (const value of this.cache.values()) URL.revokeObjectURL(value);
    this.cache.clear();
    release(this.canvas);
  }
}
