import { $$, esc } from './core.js';
export const field = (key, label, type = 'text', value = '', extra = {}) => ({
  key,
  label,
  type,
  value,
  ...extra,
});
export const choose = (key, label, values, value) =>
  field(key, label, 'select', value ?? Object.keys(values)[0], { values });
export const pages = field('pages', 'Pages', 'text', '', {
  placeholder: 'All pages',
  hint: 'For example 1, 3-5 or 7-4.',
});
export const quality = choose(
  'quality',
  'Image quality',
  { '.72': 'Compact', '.9': 'Balanced', '.97': 'High' },
  '.9'
);
export const number = (key, label, value, min, max) =>
  field(key, label, 'number', value, { min, max, required: true });
export function controls(fields = [], opts = {}) {
  return fields
    .map((f) => {
      const value = opts[f.key] ?? f.value;
      const common = `data-key="${esc(f.key)}" ${f.required ? 'required' : ''} ${f.placeholder ? 'placeholder="' + esc(f.placeholder) + '"' : ''}`;
      let element;
      if (f.type === 'range')
        element = `<input ${common} type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${Number(value)}">`;
      else if (f.type === 'select')
        element = `<select ${common}>${Object.entries(f.values)
          .map(
            ([v, s]) =>
              `<option value="${esc(v)}" ${String(value) === v ? 'selected' : ''}>${esc(s)}</option>`
          )
          .join('')}</select>`;
      else if (f.type === 'checkbox')
        element = `<input ${common} type="checkbox" ${value ? 'checked' : ''}>`;
      else if (f.type === 'textarea')
        element = `<textarea ${common} rows="3">${esc(value)}</textarea>`;
      else
        element = `<input ${common} type="${f.type}" value="${esc(value)}" ${f.type === 'number' ? 'min="' + f.min + '" max="' + f.max + '"' : ''} ${f.type === 'password' ? 'autocomplete="new-password" spellcheck="false"' : ''}>`;
      return `<label class="field ${f.type === 'checkbox' ? 'check' : ''}"><span>${esc(f.label)}</span>${element}${f.hint ? '<small>' + esc(f.hint) + '</small>' : ''}</label>`;
    })
    .join('');
}
export function values(el) {
  return Object.fromEntries(
    $$('[data-key]', el).map((f) => [
      f.dataset.key,
      f.type === 'checkbox'
        ? f.checked
        : ['number', 'range'].includes(f.type)
          ? f.valueAsNumber
          : f.value,
    ])
  );
}
export function valid(el) {
  return $$('input,select,textarea', el).every((item) => item.reportValidity());
}
export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
