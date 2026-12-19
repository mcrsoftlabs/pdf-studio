import { AI } from '../ai.js';
import { textResult } from '../core.js';
import { extract } from '../text.js';
import { choose, pages } from '../fields.js';
export const fields = [
  choose('length', 'Summary length', { short: 'Short', medium: 'Medium', long: 'Long' }, 'medium'),
  pages,
];
export const note =
  'AI settings lets you choose a browser model or local sentence ranking. If a model is unavailable, selected sentences are returned.';
export async function run(job) {
  const text = (await extract(job)).map((p) => p.text).join('\n\n');
  const output = await AI.ask('summarize', text, job.options, job);
  return textResult(job.file, 'summary', output.text, 'txt', output.message);
}
