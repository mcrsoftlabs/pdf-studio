import { converted, sourceField } from '../recognition.js';
import { lib, result, eachPage, bytes, toBlob, LIMIT, requireThat } from '../core.js';
import { pages, choose } from '../fields.js';
export const fields = [
  sourceField,
  choose('layout', 'Word layout', {
    flow: 'Editable • keep line indents',
    simple: 'Editable • plain paragraphs',
    facsimile: 'Visual copy • page images',
  }),
  pages,
];
export const note =
  'Editable mode infers spacing and text from each page. Use visual copy for exact page appearance without text editing.';
export async function run(job) {
  const d = await lib('docx.umd.js', 'docx'),
    sections = [];
  if (job.options.layout === 'facsimile') {
    let used = 0;
    await eachPage(job, async ({ canvas, view }) => {
      const data = await bytes(await toBlob(canvas, 'image/jpeg', 0.94));
      requireThat((used += data.length) < LIMIT.bytes, 'Select fewer pages.');
      const width = (view.width * 4) / 3,
        height = (view.height * 4) / 3;
      sections.push({
        properties: {
          page: {
            size: { width: Math.round(width * 15), height: Math.round(height * 15) },
            margin: { top: 0, left: 0, right: 0, bottom: 0 },
          },
        },
        children: [
          new d.Paragraph({
            spacing: { before: 0, after: 0 },
            children: [
              new d.ImageRun({
                type: 'jpg',
                data,
                transformation: { width: width * 0.98, height: height * 0.98 },
              }),
            ],
          }),
        ],
      });
    });
  } else {
    const data = await converted(job),
      flow = job.options.layout !== 'simple';
    const children = data.flatMap(({ rows }, i) => {
      const left = rows.reduce((v, r) => Math.min(v, r.left), Infinity);
      return (rows.length ? rows : [{ text: '', size: 11, left: 0 }]).map(
        (r, j) =>
          new d.Paragraph({
            pageBreakBefore: i > 0 && j === 0,
            indent: {
              left: flow ? Math.round(Math.max(0, Math.min(5300, (r.left - left) * 20))) : 0,
            },
            spacing: {
              after: 50,
              before:
                flow && j
                  ? Math.round(
                      Math.max(0, Math.min(700, (rows[j - 1].y - r.y - r.size * 1.3) * 20))
                    )
                  : 0,
            },
            children: [
              new d.TextRun({
                text: r.text,
                size: Math.round(Math.min(64, Math.max(8, r.size)) * 2),
                bold: flow && r.size > 16,
              }),
            ],
          })
      );
    });
    sections.push({ children });
  }
  return result(
    job.file,
    'word',
    'docx',
    await d.Packer.toBlob(new d.Document({ sections })),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}
