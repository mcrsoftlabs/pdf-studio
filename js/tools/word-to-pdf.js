import { lib } from '../core.js';
import { cleanHtml, printBlocks, paper, checkPackage } from '../print.js';
export const fields = [paper];
export const note =
  'DOCX only. Reflows headings, paragraphs, lists, tables and embedded images into page images. Word pagination, floating elements and custom fonts may change.';
export async function run(job) {
  const mammoth = await lib('mammoth.browser.min.js', 'mammoth');
  await checkPackage(job.file);
  const output = await mammoth.convertToHtml(
    { arrayBuffer: await job.file.arrayBuffer() },
    { externalFileAccess: false }
  );
  return printBlocks(job, [cleanHtml(output.value)]);
}
