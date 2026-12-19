import { extract } from '../text.js';
import { textResult } from '../core.js';
import { pages } from '../fields.js';
export const fields = [pages];
export const note = 'Heading levels are estimated from the size of the extracted text.';
export async function run(job) {
  const data = await extract(job);
  const sizes = data.flatMap((p) => p.rows.map((r) => r.size)).sort((a, b) => a - b);
  const normal = sizes[Math.floor((sizes.length - 1) / 2)] || 12;
  const text = data
    .map((p) =>
      p.rows
        .map(
          ({ size, text }) =>
            (size > normal * 1.65 ? '# ' : size > normal * 1.2 ? '## ' : '') +
            text.replace(/^[•●]\s*/, '- ').replaceAll('<', '&lt;')
        )
        .join('\n\n')
    )
    .join('\n\n---\n\n');
  return textResult(job.file, 'text', text, 'md');
}
