import { AI } from '../ai.js';
import { textResult, requireThat } from '../core.js';
import { extract } from '../text.js';
import { choose, pages } from '../fields.js';
const languages = {
  en: 'English',
  es: 'Spanish',
  ml: 'Malayalam',
  hi: 'Hindi',
  ta: 'Tamil',
  bn: 'Bengali',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  ar: 'Arabic',
  ru: 'Russian',
  nl: 'Dutch',
};
export const fields = [
  choose('from', 'Source language', languages, 'en'),
  choose('to', 'Translate to', languages, 'es'),
  pages,
];
export const note =
  'English ↔ Spanish models are included. Other pairs depend on your browser’s local Translator API, which may need a model download. Output is plain text.';
export async function run(job) {
  requireThat(job.options.from !== job.options.to, 'Choose two different languages.');
  const text = (await extract(job)).map((p) => p.text).join('\n\n');
  const output = await AI.ask('translate', text, job.options, job);
  return textResult(job.file, 'translated', output.text, 'txt', output.message);
}
