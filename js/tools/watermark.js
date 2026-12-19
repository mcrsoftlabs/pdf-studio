import { applyLayers } from '../core.js';
import { field, choose, number, pages } from '../fields.js';
export const fields = [
  field('text', 'Watermark text', 'text', 'DRAFT', { required: true }),
  number('opacity', 'Opacity (%)', 25, 1, 100),
  choose('angle', 'Direction', { '-35': 'Diagonal', 0: 'Horizontal', 35: 'Reverse diagonal' }, '-35'),
  number('size', 'Size in points', 72, 10, 300),
  field('color', 'Color', 'color', '#554a86'),
  pages,
];
export function run(job) {
  const o = job.options;
  return applyLayers(job, 'watermarked', (c, view) => {
    const ctx = c.getContext('2d');
    ctx.scale(c.width / view.width, c.height / view.height);
    ctx.translate(view.width / 2, view.height / 2);
    ctx.rotate((+o.angle * Math.PI) / 180);
    ctx.fillStyle = o.color;
    ctx.globalAlpha = +o.opacity / 100;
    ctx.font = 'bold ' + o.size + 'px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(o.text, 0, 0, view.width * 0.9);
  });
}
