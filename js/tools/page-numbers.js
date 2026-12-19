import { applyLayers } from '../core.js';
import { field, choose, number, pages } from '../fields.js';
export const fields = [
  choose('place', 'Placement', {
    bc: 'Bottom center',
    br: 'Bottom right',
    bl: 'Bottom left',
    tc: 'Top center',
    tr: 'Top right',
    tl: 'Top left',
  }),
  field('template', 'Number format', 'text', '{n} / {total}', {
    required: true,
    hint: 'Use {n} for the current number and {total} for the page count.',
  }),
  number('start', 'Start at', 1, 0, 99999),
  number('size', 'Size in points', 11, 6, 80),
  field('color', 'Text color', 'color', '#263049'),
  pages,
];
export function run(job) {
  const o = job.options;
  return applyLayers(job, 'numbered', (c, v, index, i, total) => {
    const ctx = c.getContext('2d'),
      align = o.place[1],
      margin = 24;
    ctx.scale(c.width / v.width, c.height / v.height);
    ctx.fillStyle = o.color;
    ctx.font = o.size + 'px Inter, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = { l: 'left', r: 'right', c: 'center' }[align];
    const text = o.template
      .replaceAll('{n}', String(+o.start + i))
      .replaceAll('{total}', String(total));
    ctx.fillText(
      text,
      align === 'l' ? margin : align === 'r' ? v.width - margin : v.width / 2,
      o.place[0] === 't' ? margin : v.height - margin
    );
  });
}
