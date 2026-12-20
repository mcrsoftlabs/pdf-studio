import { $, $$, clamp, errorText, render, release, viewPdf, mobile } from './core.js';
import { icon } from './icons.js';

export function rect(mark) {
  const [x, y] = mark.pts[0],
    [u, v] = mark.pts.at(-1);
  return [Math.min(x, u), Math.min(y, v), Math.abs(u - x), Math.abs(v - y)];
}
export function pdfRect(view, mark) {
  const [x, y, w, h] = rect(mark);
  const [a, b] = view.convertToPdfPoint(x * view.width, y * view.height);
  const [c, d] = view.convertToPdfPoint((x + w) * view.width, (y + h) * view.height);
  return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)];
}
// Positions are fractions of the displayed, rotated page. Stroke sizes are PDF points.
export function paintMarks(canvas, view, marks) {
  const ctx = canvas.getContext('2d');
  const W = view.width,
    H = view.height;
  for (const m of marks) {
    ctx.save();
    ctx.scale(canvas.width / W, canvas.height / H);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle = m.color || '#24233c';
    ctx.lineWidth = m.size || 2;
    const [a, b] = m.pts[0],
      [x, y, w, h] = rect(m);
    if (m.mode === 'draw') {
      ctx.beginPath();
      ctx.moveTo(a * W, b * H);
      for (const [u, v] of m.pts) ctx.lineTo(u * W, v * H);
      if (m.pts.length === 1) ctx.lineTo(a * W + 0.05, b * H + 0.05);
      ctx.stroke();
    } else if (m.mode === 'seal') {
      const w = Math.min(
          W * m.fraction,
          ((H - (m.stampDate ? 16 : 0)) * m.image.width) / m.image.height
        ),
        h = (w * m.image.height) / m.image.width;
      const left = clamp(a * W - w / 2, 0, W - w),
        top = clamp(b * H - h / 2, 0, H - h - (m.stampDate ? 16 : 0));
      ctx.drawImage(m.image, left, top, w, h);
      if (m.stampDate) {
        ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(m.stampDate, left + w / 2, top + h + 12);
      }
    } else if (['text', 'date', 'typed'].includes(m.mode)) {
      ctx.font =
        (m.mode === 'typed' ? 'italic ' : '') +
        m.size +
        'px ' +
        (m.mode === 'typed' ? 'Georgia,serif' : 'Inter,Arial,sans-serif');
      ctx.textBaseline = 'top';
      for (const [i, line] of m.text.split('\n').entries())
        ctx.fillText(line, a * W, b * H + i * m.size * 1.22);
    } else if (m.mode === 'highlight') {
      ctx.fillStyle = '#ffdd21';
      ctx.globalAlpha = 0.43;
      ctx.fillRect(x * W, y * H, w * W, h * H);
    } else if (m.mode === 'redact') {
      // Snap outwards, fully overwriting boundary pixels before lossless encoding.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(
        Math.floor(x * canvas.width),
        Math.floor(y * canvas.height),
        Math.ceil((x + w) * canvas.width) - Math.floor(x * canvas.width),
        Math.ceil((y + h) * canvas.height) - Math.floor(y * canvas.height)
      );
    } else if (m.mode === 'crop' || m.mode === 'field' || m.mode === 'box') {
      if (m.mode === 'crop') {
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.rect(x * W, y * H, w * W, h * H);
        ctx.fillStyle = '#22234477';
        ctx.fill('evenodd');
      } else {
        ctx.fillStyle = '#7756ff33';
        ctx.fillRect(x * W, y * H, w * W, h * H);
      }
      ctx.strokeStyle = '#673cff';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 4]);
      ctx.strokeRect(x * W, y * H, w * W, h * H);
    }
    ctx.restore();
  }
}
const btn = (id, key, label) =>
  `<button type="button" data-act="${id}" title="${label}" aria-label="${label}" class="square">${icon(key, 17)}</button>`;
export class Stage {
  constructor(root, file, brush, notice) {
    this.root = root;
    this.brush = brush;
    this.notice = notice;
    this.index = 0;
    this.zoom = 1;
    this.marks = [];
    this.redo = [];
    this.closed = false;
    root.innerHTML = `<div class="stage-bar">
      <div>${btn('prev', 'chevron-left', 'Previous page')}<input type="number" aria-label="Page number" min="1" value="1"><span class="total"></span>${btn('next', 'chevron-right', 'Next page')}</div>
      <div>${btn('less', 'zoom-out', 'Zoom out')}<button type="button" data-act="fit" title="Fit width">100%</button>${btn('more', 'zoom-in', 'Zoom in')}</div>
      ${brush ? '<div>' + btn('pan', 'hand', 'Toggle scrolling instead of drawing') + btn('undo', 'undo-2', 'Undo') + btn('redo', 'redo-2', 'Redo') + btn('clear', 'trash-2', 'Clear this page') + '</div>' : ''}
    </div>
    <div class="scroll"><div class="paper"></div><div class="loading" role="status">Opening PDF…</div></div>
    <div class="mark-count"></div>`;
    this.paper = $('.paper', root);
    this.status = $('.loading', root);
    this.scroll = $('.scroll', root);
    this.input = $('input', root);
    root.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act || this.busy || !this.pdf) return;
      switch (act) {
        case 'prev':
          return this.go(this.index - 1);
        case 'next':
          return this.go(this.index + 1);
        case 'fit':
        case 'more':
        case 'less':
          this.zoom =
            act === 'fit' ? 1 : clamp(this.zoom + (act === 'more' ? 0.25 : -0.25), 0.5, 3);
          return this.go(this.index);
        case 'pan':
          this.pan = root.classList.toggle('pan-mode');
          $('[data-act="pan"]', root).setAttribute('aria-pressed', this.pan);
          this.notice(
            this.pan ? 'Scroll mode. Tap the hand to resume marking.' : 'Marking enabled.'
          );
          break;
        case 'undo':
          if (this.marks.length) this.redo.push(this.marks.pop());
          break;
        case 'redo':
          if (this.redo.length) this.marks.push(this.redo.pop());
          break;
        case 'clear':
          this.marks = this.marks.filter((m) => m.index !== this.index);
          this.redo = [];
          break;
      }
      this.refresh();
    };
    let drag;
    this.scroll.onpointerdown = (e) => {
      if (!this.pan || e.pointerType !== 'mouse' || !this.paper.contains(e.target)) return;
      drag = {
        x: e.clientX,
        y: e.clientY,
        left: this.scroll.scrollLeft,
        top: this.scroll.scrollTop,
      };
      this.scroll.setPointerCapture(e.pointerId);
    };
    this.scroll.onpointermove = (e) => {
      if (drag) this.scroll.scrollTo(drag.left + drag.x - e.clientX, drag.top + drag.y - e.clientY);
    };
    this.scroll.onpointerup =
      this.scroll.onpointercancel =
      this.scroll.onlostpointercapture =
        () => (drag = null);
    $$('button,input', root).forEach((el) => (el.disabled = true));
    this.input.onchange = () =>
      this.pdf && this.go(clamp(Math.round(+this.input.value) - 1, 0, this.pdf.numPages - 1));
    this.ready = this.start(file);
  }
  async start(file) {
    try {
      this.busy = true;
      this.pdf = await viewPdf(file);
      if (this.closed) {
        await this.pdf.destroy();
        return;
      }
      this.input.max = this.pdf.numPages;
      $('.total', this.root).textContent = '/ ' + this.pdf.numPages;
      this.busy = false;
      await this.go(0);
    } catch (e) {
      this.failed = true;
      this.busy = false;
      this.status.hidden = false;
      this.status.textContent = errorText(e);
    }
  }
  async go(index) {
    if (this.busy || this.closed || !this.pdf || index < 0 || index >= this.pdf.numPages) return;
    this.index = index;
    this.busy = true;
    this.failed = false;
    this.input.value = index + 1;
    this.status.hidden = false;
    this.status.textContent = 'Rendering…';
    $$('button,input', this.root).forEach((el) => (el.disabled = true));
    this.paper.style.width = this.zoom * 100 + '%';
    $('[data-act="fit"]', this.root).textContent = Math.round(this.zoom * 100) + '%';
    release(this.canvas);
    release(this.layer);
    this.layer = null;
    try {
      const page = await this.pdf.getPage(index + 1);
      const width = page.getViewport({ scale: 1 }).width;
      const scale = Math.max(1.1, (this.paper.clientWidth / width) * Math.min(devicePixelRatio, 2));
      const { canvas, view } = await render(page, scale, mobile ? 2000000 : 5500000);
      page.cleanup();
      if (this.closed) {
        release(canvas);
        return;
      }
      this.canvas = canvas;
      this.view = view;
      this.paper.replaceChildren(canvas);
      canvas.setAttribute('aria-label', 'Page ' + (index + 1));
      if (this.brush) this.bindLayer();
      this.scroll.scrollTo(0, 0);
      this.status.hidden = true;
    } catch (e) {
      this.failed = true;
      this.status.textContent = errorText(e);
    } finally {
      this.busy = false;
      $$('button,input', this.root).forEach((el) => (el.disabled = false));
      $('[data-act="prev"]', this.root).disabled = !index;
      $('[data-act="next"]', this.root).disabled = index === this.pdf.numPages - 1;
      this.refresh();
    }
  }
  refresh(active) {
    if (!this.layer || this.closed) return;
    const list = this.marks.filter((m) => m.index === this.index);
    if (active) list.push(active);
    this.layer.getContext('2d').clearRect(0, 0, this.layer.width, this.layer.height);
    paintMarks(this.layer, this.view, list.at(-1)?.mode === 'crop' ? list.slice(-1) : list);
    $('[data-act="undo"]', this.root).disabled = !this.marks.length;
    $('[data-act="redo"]', this.root).disabled = !this.redo.length;
    $('[data-act="clear"]', this.root).disabled = !list.length;
    $('.mark-count', this.root).textContent =
      this.marks.length + ' marks on ' + new Set(this.marks.map((m) => m.index)).size + ' pages';
  }
  bindLayer() {
    const c = (this.layer = document.createElement('canvas'));
    c.className = 'marks';
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    this.paper.append(c);
    $('[data-act="pan"]', this.root).setAttribute('aria-pressed', !!this.pan);
    const point = (e) => {
      const r = c.getBoundingClientRect();
      return [
        clamp((e.clientX - r.left) / r.width, 0, 1),
        clamp((e.clientY - r.top) / r.height, 0, 1),
      ];
    };
    let active, pointer, frame;
    c.onpointerdown = (e) => {
      if (active || !e.isPrimary || e.button !== 0) return;
      const brush = this.brush();
      if (!brush?.mode) return;
      if (brush.mode === 'seal' && !brush.image)
        return this.notice('Draw or load a signature or seal first.');
      if (['text', 'date', 'typed'].includes(brush.mode) && !brush.text?.trim()) {
        this.notice('Enter text or a date before placing it.');
        return;
      }
      pointer = e.pointerId;
      c.setPointerCapture(pointer);
      active = { ...brush, index: this.index, pts: [point(e)] };
      this.refresh(active);
    };
    c.onpointermove = (e) => {
      if (!active || pointer !== e.pointerId) return;
      if (active.mode === 'draw') {
        const pt = point(e),
          prev = active.pts.at(-1);
        if (
          Math.hypot((pt[0] - prev[0]) * this.view.width, (pt[1] - prev[1]) * this.view.height) >
          0.2
        )
          active.pts.push(pt);
      } else active.pts[1] = point(e);
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.refresh(active);
        });
    };
    c.onpointerup = (e) => {
      if (!active || pointer !== e.pointerId) return;
      active.pts.push(point(e));
      const [, , w, h] = rect(active);
      if (
        ['draw', 'text', 'typed', 'date', 'seal'].includes(active.mode) ||
        (w * this.view.width > 2 && h * this.view.height > 2)
      ) {
        this.marks.push(active);
        this.redo = [];
      } else this.notice('Drag to select a larger area.');
      active = null;
      this.refresh();
    };
    c.onlostpointercapture = c.onpointercancel = (e) => {
      if (e.pointerId === pointer) {
        active = null;
        this.refresh();
      }
    };
  }
  close() {
    this.closed = true;
    release(this.layer);
    release(this.canvas);
    this.pdf?.destroy().catch(() => {});
    this.root.onclick = null;
  }
}
