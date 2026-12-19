import { pictures, pictureSettings } from '../pictures.js';
export const fields = pictureSettings;
export const note = 'One image per page. Change the image order with the arrow buttons.';
export const run = (job) => pictures(job);
