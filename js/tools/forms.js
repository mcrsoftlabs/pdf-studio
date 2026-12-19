import { openPdf, savePdf, withView, requireThat } from '../core.js';
import { choose, field, controls } from '../fields.js';
import { pdfRect } from '../stage.js';
export const fields = [
  choose('mode', 'Drag to add', { field: 'Text field', box: 'Checkbox' }),
  field('prefix', 'New field name', 'text', 'Field'),
  field('flat', 'Flatten fields after filling', 'checkbox', false),
];
export const note =
  'Fill existing AcroForm fields below or drag to create new ones. New fields use automatic numbering. XFA and digital signatures are excluded.';
export const brush = (o) => ({ mode: o.mode, name: o.prefix?.trim() || 'Field' });
function describe(f, i) {
  const key = 'f' + i,
    name = f.getName();
  if (f.isReadOnly()) return null;
  if (f instanceof PDFLib.PDFTextField)
    return field(key, name, f.isMultiline() ? 'textarea' : 'text', f.getText() || '');
  if (f instanceof PDFLib.PDFCheckBox) return field(key, name, 'checkbox', f.isChecked());
  if ([PDFLib.PDFRadioGroup, PDFLib.PDFOptionList, PDFLib.PDFDropdown].some((t) => f instanceof t)) {
    const chosen = f.getSelected();
    if (Array.isArray(chosen) && chosen.length > 1) return null;
    return choose(
      key,
      name,
      Object.fromEntries([['', '—'], ...f.getOptions().map((o) => [o, o])]),
      Array.isArray(chosen) ? chosen[0] || '' : chosen || ''
    );
  }
}
export async function setup({ file, extra, signal }) {
  const pdf = await openPdf(file);
  if (signal.aborted) return;
  const inputs = pdf.getForm().getFields().map(describe).filter(Boolean);
  extra.innerHTML = inputs.length
    ? '<h3>Existing fields</h3>' + controls(inputs)
    : '<small>No supported fillable fields found. Draw one on the page, or use Edit PDF for fixed text.</small>';
}
export async function run({ file, marks, options: o }) {
  const pdf = await openPdf(file),
    form = pdf.getForm();
  const input = form.getFields();
  requireThat(marks.length || input.length, 'Draw a new field on the PDF first.');
  for (const [i, f] of input.entries()) {
    const v = o['f' + i];
    if (v === undefined || v === describe(f, i)?.value) continue;
    if (f instanceof PDFLib.PDFTextField) f.setText(v);
    else if (f instanceof PDFLib.PDFCheckBox) v ? f.check() : f.uncheck();
    else if (v) f.select(v);
    else f.clear();
  }
  if (marks.length)
    await withView(file, async (view) => {
      let n = 1;
      for (const m of marks) {
        const p = pdf.getPage(m.index);
        const [x, y, width, height] = pdfRect(
          (await view.getPage(m.index + 1)).getViewport({ scale: 1 }),
          m
        );
        let name;
        do {
          name = m.name.replace(/\./g, '_') + ' ' + n++;
        } while (form.getFieldMaybe(name));
        const f = m.mode === 'field' ? form.createTextField(name) : form.createCheckBox(name);
        f.addToPage(p, { x, y, width, height, borderWidth: 1 });
      }
    });
  if (o.flat) form.flatten();
  return savePdf(file, 'forms', pdf);
}
