import { extract } from '../text.js';
import { lib, result } from '../core.js';
import { pages } from '../fields.js';
export const fields = [pages];
export const note =
  'Editable text with page breaks. For scans, run OCR first. Images and complex layouts are omitted.';
export async function run(job) {
  const d = await lib('docx.umd.js', 'docx');
  const pages = await extract(job);
  const children = pages.flatMap(({ rows }, i) =>
    (rows.length ? rows : [{ text: '', size: 11 }]).map(
      ({ text, size }, j) =>
        new d.Paragraph({
          pageBreakBefore: i > 0 && j === 0,
          spacing: { after: 70 },
          children: [new d.TextRun({ text, size: Math.round(Math.min(64, Math.max(8, size)) * 2) })],
        })
    )
  );
  const file = new d.Document({ sections: [{ children }] });
  return result(
    job.file,
    'editable',
    'docx',
    await d.Packer.toBlob(file),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}
