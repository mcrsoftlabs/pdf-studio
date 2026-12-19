import { AI } from '../ai.js';
import { textResult, requireThat } from '../core.js';
import { extract } from '../text.js';
import { choose, pages } from '../fields.js';
const languages = {
  en: 'English',
  ml: 'Malayalam (മലയാളം)',
  es: 'Spanish',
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
  choose('to', 'Translate to', languages, 'ml'),
  pages,
];
export const note =
  'English → Malayalam is selected by default. English ↔ Malayalam works locally using bundled models. Output is plain text.';
const unsupported = 'ഈ ബ്രൗസറിൽ തിരഞ്ഞെടുത്ത ഭാഷകൾ തമ്മിലുള്ള വിവർത്തനം ലഭ്യമല്ല.';
async function statusOf(options) {
  let timer;
  try {
    return await Promise.race([
      AI.available('translate', options),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve('unknown'), 4000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const unknown = 'ഈ ബ്രൗസറിൽ വിവർത്തന സൗകര്യം ലഭ്യമാണോ എന്ന് സ്ഥിരീകരിക്കാനായില്ല. വീണ്ടും ശ്രമിക്കുക.';
export function setup({ form, extra, signal }) {
  const source = form.querySelector('[data-key="from"]');
  const target = form.querySelector('[data-key="to"]');
  extra.setAttribute('role', 'status');
  let revision = 0;
  async function update() {
    const current = ++revision;
    const from = source.value,
      to = target.value;
    extra.textContent = 'Checking on-device language support…';
    const status = await statusOf({ from, to });
    if (signal.aborted || current !== revision) return;
    extra.textContent =
      from === to
        ? 'Choose two different languages.'
        : status === 'unknown'
          ? unknown
          : status === 'bundled'
            ? [from, to].includes('ml')
              ? 'മലയാളം വിവർത്തന മോഡൽ ആപ്പിൽ ഉൾപ്പെടുത്തിയിട്ടുണ്ട്.'
              : 'Local translation model included.'
            : status === 'available'
              ? 'On-device translation ready.'
              : status === 'unavailable'
                ? [from, to].includes('ml')
                  ? unsupported
                  : 'This language pair is unavailable in this browser.'
                : 'Your browser may need to download a local language pack.';
  }
  form.addEventListener('change', update, { signal });
  return update();
}
export async function run(job) {
  requireThat(job.options.from !== job.options.to, 'Choose two different languages.');
  if ([job.options.from, job.options.to].includes('ml')) {
    const status = await statusOf(job.options);
    requireThat(status !== 'unknown', unknown);
    requireThat(status !== 'unavailable', unsupported);
  }
  const documentPages = await extract(job);
  const text = documentPages.map((p) => p.text).join('\n\n');
  const output = await AI.ask('translate', text, { ...job.options, documentPages }, job);
  return textResult(job.file, 'translated', output.text, 'txt', output.message);
}
