import { cleanHtml, printBlocks, paper } from '../print.js';
export const fields = [paper];
export const note =
  'Prints safe HTML text, lists, tables and embedded raster images as page images. Scripts, source CSS and linked resources are excluded.';
export const run = async (job) => printBlocks(job, [cleanHtml(await job.file.text())]);
