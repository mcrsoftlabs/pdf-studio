import { canvasFor, release, clamp, requireThat } from './core.js';
export const full = () => [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const area = (q) => (cross(q[0], q[1], q[2]) + cross(q[0], q[2], q[3])) / 2;
export const valid = (q) =>
  q.every((p, i) => cross(p, q[(i + 1) % 4], q[(i + 2) % 4]) > 0.003) && area(q) > 0.025;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const gray = (d, i) => (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
// Keep only the outer hull. Iteratively discard vertices contributing the
// least area, leaving a quadrilateral even for a mildly curled paper edge.
function quad(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function side(list) {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  }
  const hull = side(points).concat(side(points.reverse()));
  while (hull.length > 4) {
    let index = 0,
      least = Infinity;
    for (let i = 0; i < hull.length; i++) {
      const loss = cross(hull.at(i - 1), hull[i], hull[(i + 1) % hull.length]);
      if (loss < least) {
        least = loss;
        index = i;
      }
    }
    hull.splice(index, 1);
  }
  if (hull.length !== 4) return null;
  let start = 0;
  hull.forEach(([x, y], i) => {
    if (x + y < hull[start][0] + hull[start][1]) start = i;
  });
  return hull.slice(start).concat(hull.slice(0, start));
}
export function detect(source) {
  if (source.width < 12 || source.height < 12) return null;
  const c = canvasFor(
    source.width,
    source.height,
    Math.min(1, 400 / Math.max(source.width, source.height))
  );
  const w = c.width,
    h = c.height,
    n = w * h,
    ctx = c.getContext('2d');
  ctx.drawImage(source, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  release(c);
  const luma = new Uint8Array(n),
    hist = new Uint32Array(256);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = gray(d, i * 4);
    luma[i] = v;
    sum += v;
    hist[v]++;
  }
  let cut = 128,
    best = 0,
    count = 0,
    acc = 0;
  for (let t = 0; t < 255; t++) {
    count += hist[t];
    acc += t * hist[t];
    if (!count || count === n) continue;
    const score = (sum * count - n * acc) ** 2 / (count * (n - count));
    if (score > best) {
      cut = t;
      best = score;
    }
  }
  const queue = new Int32Array(n),
    seen = new Uint8Array(n);
  let candidate = null,
    highest = 0;
  for (const threshold of new Set([cut, Math.max(60, cut - 28), Math.min(230, cut + 32), 185])) {
    seen.fill(0);
    for (let i = 0; i < n; i++) {
      if (seen[i] || luma[i] <= threshold) continue;
      let head = 0,
        len = 1,
        border = 0;
      queue[0] = i;
      seen[i] = 1;
      const edge = [];
      while (head < len) {
        const at = queue[head++],
          x = at % w,
          y = Math.floor(at / w);
        let boundary = false;
        if (!x || !y || x === w - 1 || y === h - 1) border++;
        for (const next of [x ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) {
          if (next < 0 || next >= n || luma[next] <= threshold) {
            boundary = true;
            continue;
          }
          if (!seen[next]) {
            seen[next] = 1;
            queue[len++] = next;
          }
        }
        if (boundary) edge.push([x / (w - 1), y / (h - 1)]);
      }
      if (len < n * 0.1 || border > (w + h) * 0.8) continue;
      const q = quad(edge);
      if (!q || !valid(q)) continue;
      const a = area(q),
        fill = len / (a * n);
      if (a < 0.14 || a > 0.985 || fill < 0.57 || fill > 1.18) continue;
      const score = a * Math.min(1, fill) * (1 - border / (2 * w + 2 * h));
      if (score > highest) {
        candidate = q;
        highest = score;
      }
    }
  }
  if (!candidate) return null;
  const center = [0, 1].map((k) => candidate.reduce((s, p) => s + p[k], 0) / 4);
  return candidate.map((p) => p.map((v, k) => clamp(v + (v - center[k]) * 0.012, 0, 1)));
}
// Project the output rectangle back through a homography. Sample bilinearly
// to avoid jagged diagonal lines and small text on skewed camera photos.
function rectify(c, q) {
  requireThat(valid(q), 'Move the four corners around the document.');
  const w = c.width,
    h = c.height;
  const [a, b, e, f] = q.map(([x, y]) => [x * (w - 1), y * (h - 1)]);
  const out = canvasFor(Math.max(dist(a, b), dist(f, e)) + 1, Math.max(dist(a, f), dist(b, e)) + 1);
  const W = out.width,
    H = out.height,
    ctx = out.getContext('2d');
  const src = c.getContext('2d').getImageData(0, 0, w, h).data,
    pixels = ctx.createImageData(W, H),
    dst = pixels.data;
  const dx = b[0] - e[0],
    dy = b[1] - e[1],
    ex = f[0] - e[0],
    ey = f[1] - e[1];
  const sx = a[0] - b[0] + e[0] - f[0],
    sy = a[1] - b[1] + e[1] - f[1],
    det = dx * ey - dy * ex;
  const g = (sx * ey - sy * ex) / det,
    k = (dx * sy - dy * sx) / det;
  const A = b[0] * (1 + g) - a[0],
    B = f[0] * (1 + k) - a[0],
    C = b[1] * (1 + g) - a[1],
    D = f[1] * (1 + k) - a[1];
  for (let j = 0, i = 0; j < H; j++) {
    const v = j / Math.max(1, H - 1);
    for (let u0 = 0; u0 < W; u0++, i += 4) {
      const u = u0 / Math.max(1, W - 1),
        den = 1 + g * u + k * v;
      const x = clamp((A * u + B * v + a[0]) / den, 0, w - 1),
        y = clamp((C * u + D * v + a[1]) / den, 0, h - 1);
      const l = Math.floor(x),
        t = Math.floor(y),
        fx = x - l,
        fy = y - t;
      const p = 4 * (t * w + l),
        r = p + (l < w - 1 ? 4 : 0),
        down = t < h - 1 ? 4 * w : 0;
      for (let z = 0; z < 3; z++)
        dst[i + z] =
          ((1 - fx) * src[p + z] + fx * src[r + z]) * (1 - fy) +
          ((1 - fx) * src[p + down + z] + fx * src[r + down + z]) * fy;
      dst[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return out;
}
// The local 85th percentile estimates paper brightness without treating
// dark letters as the background. Interpolate estimates across tile edges.
function illumination(data, w, h) {
  const step = Math.max(12, Math.ceil(Math.max(w, h) / 26)),
    nx = Math.ceil(w / step),
    ny = Math.ceil(h / step);
  const levels = new Float32Array(nx * ny),
    hist = new Uint32Array(256);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      hist.fill(0);
      let n = 0;
      for (let y = j * step; y < Math.min(h, (j + 1) * step); y += 2)
        for (let x = i * step; x < Math.min(w, (i + 1) * step); x += 2) {
          hist[gray(data, 4 * (y * w + x))]++;
          n++;
        }
      let acc = 0,
        t = 0;
      while (t < 255 && (acc += hist[t]) < n * 0.85) t++;
      levels[j * nx + i] = clamp(t, 92, 250);
    }
  return (x, y) => {
    const u = clamp(x / step - 0.5, 0, nx - 1),
      v = clamp(y / step - 0.5, 0, ny - 1);
    const l = Math.floor(u),
      t = Math.floor(v),
      p = t * nx + l,
      r = l + 1 < nx ? p + 1 : p,
      b = t + 1 < ny ? nx : 0;
    const fx = u - l,
      fy = v - t;
    return (
      250 /
      ((levels[p] * (1 - fx) + levels[r] * fx) * (1 - fy) +
        (levels[p + b] * (1 - fx) + levels[r + b] * fx) * fy)
    );
  };
}
export function processScan(c, corners, o) {
  if (o.correct && corners && c.width > 2 && c.height > 2) {
    const out = rectify(c, corners);
    c.width = out.width;
    c.height = out.height;
    c.getContext('2d').drawImage(out, 0, 0);
    release(out);
  }
  if (o.filter === 'color' && !o.shadow) return;
  const w = c.width,
    h = c.height,
    ctx = c.getContext('2d'),
    im = ctx.getImageData(0, 0, w, h),
    d = im.data;
  const gain = o.shadow ? illumination(d, w, h) : null;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const f = gain ? gain(x, y) : 1;
      if (o.filter === 'color') {
        d[i] *= f;
        d[i + 1] *= f;
        d[i + 2] *= f;
      } else {
        const value = gray(d, i) * f;
        d[i] = d[i + 1] = d[i + 2] = o.filter === 'gray' ? value : value < o.threshold ? 0 : 255;
      }
    }
  ctx.putImageData(im, 0, 0);
}
